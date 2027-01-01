"""受证据约束的会话问答用例。"""

import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from time import perf_counter
from uuid import uuid4

from sqlalchemy import func, literal, select
from sqlalchemy.orm import Session

from app.agent.contracts import ToolContext
from app.agent.course_review import resolve_reply, review
from app.agent.grounded import facets
from app.agent.llm import (
    OpenAICompatibleLLM,
    PolicyResponseLLM,
    build_llm_provider,
    supported_efforts,
)
from app.agent.study_planner import plan_study
from app.agent.study_tools import run_study_tool
from app.application.configuration_service import ConfigurationService
from app.application.knowledge_service import KnowledgeService
from app.application.rag_observability_service import RagObservabilityService
from app.application.retrieval_service import RetrievalService
from app.core.chat_usage import Usage, current_usage
from app.core.errors import ProcessingError, ResourceNotFoundError
from app.core.logging import get_logger
from app.core.workspace import ensure_workspace
from app.domain.agent.models import AgentRun, AuditEvent, Conversation, ConversationMessage
from app.domain.agent.repositories import (
    AgentRunRepository,
    AuditEventRepository,
    ConversationMessageRepository,
    ConversationRepository,
)
from app.domain.knowledge.models import Document, Note
from app.extensions.contracts import ChatTurn, GroundingEvidence, LLMProvider
from app.rag.cache import build_cache
from app.rag.citation_check import references, verified_lines
from app.rag.context_budget import ContextBudgetStats, EvidenceBudgetBuilder
from app.rag.query_rewrite import choose_strategy
from app.rag.query_routing import HybridQueryRouter, QueryRoute, RuleQueryRouter
from app.rag.retrieval import Evidence

logger = get_logger(__name__)


@dataclass(frozen=True, slots=True)
class PreparedAnswer:
    conversation: Conversation
    assistant_message: ConversationMessage
    agent_run: AgentRun
    evidence: list[Evidence]
    generation_evidence: list[Evidence]
    context_budget: ContextBudgetStats
    route: QueryRoute
    provider: LLMProvider
    history: list[ChatTurn]
    explain_retrieval: bool
    answer_started_at: float
    requested_effort: str = "auto"
    plan_steps: list[str] = field(default_factory=list)
    study_context: dict | None = None
    review_detail: str = ""
    usage: Usage = field(default_factory=Usage)


class ConversationService:
    """编排会话、检索、模型流和审计，但不将模型实现绑定到领域对象。"""

    def __init__(
        self,
        *,
        provider: LLMProvider | None = None,
        retrieval_service: RetrievalService | None = None,
    ) -> None:
        self.provider = provider
        self.retrieval_service = retrieval_service or RetrievalService()
        self.conversation_repository = ConversationRepository()
        self.message_repository = ConversationMessageRepository()
        self.agent_run_repository = AgentRunRepository()
        self.audit_repository = AuditEventRepository()
        self.rag_observability = RagObservabilityService()
        self.query_router = HybridQueryRouter()

    def create_conversation(
        self,
        session: Session,
        *,
        knowledge_base_id: str,
        title: str,
        workspace_id: str | None = None,
    ) -> Conversation:
        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        KnowledgeService().get_knowledge_base(
            session,
            knowledge_base_id,
            workspace_id=resolved_workspace_id,
        )
        conversation = Conversation(
            workspace_id=resolved_workspace_id,
            knowledge_base_id=knowledge_base_id,
            title=title,
        )
        self.conversation_repository.create(session, conversation)
        session.commit()
        session.refresh(conversation)
        return conversation

    def list_conversations(
        self,
        session: Session,
        *,
        knowledge_base_id: str,
        workspace_id: str | None = None,
        limit: int = 30,
        offset: int = 0,
    ) -> list[Conversation]:
        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        KnowledgeService().get_knowledge_base(
            session,
            knowledge_base_id,
            workspace_id=resolved_workspace_id,
        )
        return self.conversation_repository.list_by_knowledge_base(
            session,
            knowledge_base_id=knowledge_base_id,
            workspace_id=resolved_workspace_id,
            limit=limit,
            offset=offset,
        )

    def list_messages(
        self, session: Session, *, conversation_id: str, workspace_id: str | None = None
    ) -> list[ConversationMessage]:
        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        self.get_conversation(
            session,
            conversation_id=conversation_id,
            workspace_id=resolved_workspace_id,
        )
        return self.message_repository.list_by_conversation(
            session,
            conversation_id=conversation_id,
            workspace_id=resolved_workspace_id,
        )

    def update_conversation(
        self,
        session: Session,
        *,
        conversation_id: str,
        title: str | None,
        pinned: bool | None = None,
        workspace_id: str | None = None,
    ) -> Conversation:
        """修改标题或置顶状态。"""

        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        if title is not None and not title.strip():
            raise ProcessingError(message="会话标题不能为空。")
        conversation = self.get_conversation(
            session,
            conversation_id=conversation_id,
            workspace_id=resolved_workspace_id,
        )
        if title is not None:
            conversation.title = title.strip()
        if pinned is not None:
            conversation.pinned = pinned
        self.audit_repository.create(
            session,
            AuditEvent(
                workspace_id=resolved_workspace_id,
                actor_type="user",
                actor_id=None,
                action="conversation_renamed" if title is not None else "conversation_pin_changed",
                target_type="conversation",
                target_id=conversation.id,
                payload={"titleLength": str(len(conversation.title))},
            ),
        )
        session.commit()
        session.refresh(conversation)
        return conversation

    def archive_conversation(
        self,
        session: Session,
        *,
        conversation_id: str,
        workspace_id: str | None = None,
    ) -> Conversation:
        """归档会话而非物理删除，保留问答引用和审计追踪能力。"""

        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        conversation = self.get_conversation(
            session,
            conversation_id=conversation_id,
            workspace_id=resolved_workspace_id,
        )
        conversation.state = "archived"
        self.audit_repository.create(
            session,
            AuditEvent(
                workspace_id=resolved_workspace_id,
                actor_type="user",
                actor_id=None,
                action="conversation_archived",
                target_type="conversation",
                target_id=conversation.id,
                payload={},
            ),
        )
        session.commit()
        session.refresh(conversation)
        return conversation

    def prepare_answer(
        self,
        session: Session,
        *,
        conversation_id: str,
        content: str,
        explain_retrieval: bool = False,
        chat_mode: bool = False,
        source_mode: str | None = None,
        reasoning_effort: str = "auto",
        context_turns: int = 3,
        study_memory: str = "",
        workspace_id: str | None = None,
    ) -> PreparedAnswer:
        """持久化用户消息和 assistant 占位，再将耗时生成交给 SSE 迭代器。"""

        resolved_workspace_id = ensure_workspace(session, workspace_id=workspace_id).id
        conversation = self.get_conversation(
            session,
            conversation_id=conversation_id,
            workspace_id=resolved_workspace_id,
        )
        settings = ConfigurationService().resolve_settings(
            session, workspace_id=resolved_workspace_id
        )
        use_library = source_mode == "library" or (
            source_mode == "auto"
            and (needs_sources(content) or matches_title(session, conversation, content))
        )
        if source_mode is not None:
            chat_mode = not use_library
        run_id = str(uuid4())
        tool = (
            run_study_tool(
                session,
                ToolContext(resolved_workspace_id, conversation.knowledge_base_id, run_id),
                content,
            )
            if chat_mode
            else None
        )
        if reasoning_effort != "auto" and reasoning_effort not in supported_efforts(settings):
            reasoning_effort = "auto"
        plan_steps: list[str] = []
        if (
            source_mode == "auto"
            and chat_mode
            and not tool
            and settings.llm_provider == "openai_compatible"
        ):
            tool, plan_steps = plan_study(
                session,
                ToolContext(resolved_workspace_id, conversation.knowledge_base_id, run_id),
                content,
                settings,
                reasoning_effort,
            )
            if reasoning_effort not in supported_efforts(settings):
                reasoning_effort = "auto"
        if source_mode == "auto" and not tool and settings.llm_provider != "openai_compatible":
            chat_mode = False
        history = (
            self._history(session, conversation, resolved_workspace_id)
            if context_turns and not tool
            else []
        )
        if chat_mode:
            # 只拼接同会话且完整的问答对；历史超出长度时优先保留最近轮次。
            recent: list[ChatTurn] = []
            remaining = 12000
            for i in range(len(history) - 1, 0, -1):
                if history[i].role != "assistant" or history[i - 1].role != "user":
                    continue
                size = len(history[i].content) + len(history[i - 1].content)
                if size > remaining and not recent:
                    recent = [
                        ChatTurn(role="user", content=history[i - 1].content[:2000]),
                        ChatTurn(role="assistant", content=history[i].content[-10000:]),
                    ]
                    break
                if size > remaining or len(recent) >= context_turns * 2:
                    break
                recent[:0] = history[i - 1 : i + 1]
                remaining -= size
            history = recent
        question = resolve_reply(content, history)
        if (
            source_mode == "auto"
            and chat_mode
            and not tool
            and len(history) >= 2
            and (
                question != content
                or (
                    needs_sources(history[-2].content)
                    and content.strip().startswith(
                        ("那", "还有", "继续", "上面", "其中", "它", "具体", "再说")
                    )
                )
            )
        ):
            use_library = True
            chat_mode = False
            if question == content:
                question = history[-2].content[:500] + " " + content
        policy = (
            RuleQueryRouter().route(question) if source_mode == "auto" and not use_library else None
        )
        if tool:
            route = tool
        elif use_library:
            route = QueryRoute(mode="rag", reason="explicit_knowledge_request")
        elif question.strip().rstrip("。！？!?") in {
            "你是什么模型",
            "你用的什么模型",
            "你用的是什么模型",
            "你是哪个模型",
            "你是什么大模型",
            "你的模型是什么",
            "你使用的是什么模型",
        }:
            name = (
                settings.llm_model
                if settings.llm_provider == "openai_compatible"
                else "本地证据摘要"
            )
            route = QueryRoute(
                mode="direct",
                reason="configured_model",
                response_text=f"当前工作区配置的问答模型是 {name}。这条回复由本地读取配置生成。",
            )
        elif policy and policy.response_text:
            route = policy
        elif chat_mode:
            if settings.llm_provider != "openai_compatible":
                raise ProcessingError(message="通用对话需要先配置问答模型。")
            route = QueryRoute(mode="direct", reason="study_chat")
        else:
            route = self.query_router.route(
                question,
                settings=settings,
                workspace_id=resolved_workspace_id,
                cache=build_cache(settings),
            )

        adaptive = (
            route.requires_rag
            and settings.adaptive_retrieval_enabled
            and settings.agentic_rag_enabled
            and settings.llm_provider == "openai_compatible"
            and bool(settings.llm_api_key)
            and self.provider is None
        )
        compound = adaptive and bool(facets(question))
        complex_query = (
            compound or choose_strategy(question) in {"hyde", "step_back"} or len(question) > 40
        )

        def search(query: str) -> list[Evidence]:
            followup = adaptive and query != question
            # 补检使用轻量原句检索，保留主检索的诊断信息，不重复调用改写或精排模型。
            retrieval = RetrievalService() if followup else self.retrieval_service
            config = settings
            if adaptive:
                config = settings.model_copy(
                    update=dict(
                        reranker_enabled=settings.reranker_enabled
                        and complex_query
                        and not followup,
                        query_rewrite_enabled=settings.query_rewrite_enabled
                        and not followup
                        and choose_strategy(query) in {"hyde", "step_back"},
                        parent_child_enabled=settings.parent_child_enabled
                        and not followup
                        and not compound,
                        reranker_candidate_limit=min(15, settings.reranker_candidate_limit),
                        dynamic_top_k_enabled=settings.dynamic_top_k_enabled and not followup,
                        dynamic_top_k_min_candidates=max(
                            settings.dynamic_top_k_min_candidates,
                            min(8, settings.dynamic_top_k_max_candidates),
                        )
                        if compound and not followup
                        else settings.dynamic_top_k_min_candidates,
                    )
                )
            return retrieval.search(
                session,
                knowledge_base_id=conversation.knowledge_base_id,
                workspace_id=resolved_workspace_id,
                query=query,
                limit=15 if followup else 8 if compound else 5 if adaptive else 4,
                settings_override=config,
            )

        positions = None
        review_detail = ""
        coverage = None
        action = "pass"
        answer = route.response_text
        if route.requires_rag:
            result = review(question, search, settings, adaptive=adaptive, effort=reasoning_effort)
            evidence = result.retrieved
            generation_evidence = result.supplied
            context_budget = result.budget
            action = result.action
            review_detail = result.detail
            if adaptive:
                strategy = "启用重排" if self.retrieval_service.reranker_name else "跳过重排"
                review_detail = f"{strategy}；{review_detail}" if review_detail else ""
            coverage = result.coverage
            positions = result.positions
            answer = result.answer
            if action == "clarify" and not evidence:
                route = QueryRoute(
                    mode="clarify", reason="missing_course_subject", response_text=answer
                )
        else:
            evidence = []
            generation_evidence, context_budget = EvidenceBudgetBuilder(
                max_tokens=settings.rag_context_max_tokens
            ).build([])
        if answer is not None:
            provider = PolicyResponseLLM(answer)
            if action == "extract":
                provider.name = "grounded_selection"
                provider.model_name = settings.llm_model
        else:
            provider = self.provider or build_llm_provider(settings)
        if isinstance(provider, OpenAICompatibleLLM) and reasoning_effort != "auto":
            provider.effort = reasoning_effort
        user_message = ConversationMessage(
            workspace_id=resolved_workspace_id,
            conversation_id=conversation.id,
            role="user",
            content=content,
            state="completed",
            citations=[],
        )
        citations = self._citation_snapshot(generation_evidence)
        assistant_message = ConversationMessage(
            workspace_id=resolved_workspace_id,
            conversation_id=conversation.id,
            role="assistant",
            content="",
            state="streaming",
            citations=citations,
            provider_name=provider.name,
            model_name=provider.model_name,
        )
        self.message_repository.create(session, user_message)
        self.message_repository.create(session, assistant_message)
        session.flush()
        # 仅保存用户消息 ID、长度和哈希，为后续受控回放建立引用，不复制原问题正文。
        agent_run = AgentRun(
            id=run_id,
            workspace_id=resolved_workspace_id,
            knowledge_base_id=conversation.knowledge_base_id,
            conversation_id=conversation.id,
            state="running",
            policy_version=f"qa-v2-{route.mode}",
            output_json={
                "coverage": coverage,
                "messageId": assistant_message.id,
                "quotePositions": positions,
            }
            if coverage or positions
            else None,
            input_json={
                "sourceUserMessageId": user_message.id,
                "queryHash": RagObservabilityService.hash_value(content),
                "queryLength": len(content),
            },
        )
        self.agent_run_repository.create(session, agent_run)
        session.flush()
        self.audit_repository.create(
            session,
            AuditEvent(
                workspace_id=resolved_workspace_id,
                actor_type="agent",
                actor_id=agent_run.id,
                action="conversation_answer_started",
                target_type="conversation_message",
                target_id=assistant_message.id,
                payload={
                    "conversationId": conversation.id,
                    "evidenceCount": str(len(evidence)),
                    "provider": provider.name,
                    "model": provider.model_name,
                    "route": route.mode,
                    "routeReason": route.reason,
                    "routeRouter": route.router,
                    "routeConfidence": f"{route.confidence:.4f}",
                    "routeCacheHit": str(route.cache_hit).lower(),
                    "verificationAction": action,
                    "contextBudgetTokens": str(context_budget.max_tokens),
                    "contextEvidenceCount": str(context_budget.selected_count),
                    "contextTruncatedCount": str(context_budget.truncated_count),
                },
            ),
        )
        self.rag_observability.record_preparation(
            session,
            run=agent_run,
            assistant_message=assistant_message,
            query=content,
            route=route,
            retrieval=self.retrieval_service,
            evidence=evidence,
            context_budget=context_budget,
        )
        session.commit()
        session.refresh(assistant_message)
        session.refresh(agent_run)
        study_context = None
        if chat_mode:
            if route.reason != "study_chat":
                history = []
            memory = study_memory.strip() if context_turns and route.reason == "study_chat" else ""
            study_context = {
                "turns": len(history) // 2,
                "memoryUsed": bool(memory),
                "tool": tool.reason
                if tool and tool.reason in {"study_activity", "review_plan"}
                else None,
            }
            if memory:
                # 作为低权限用户数据传入，不修改用户原文或工具参数。
                history = [
                    ChatTurn(
                        role="user",
                        content="学习偏好（仅供参考，以本次问题为准）："
                        + json.dumps(memory, ensure_ascii=False),
                    ),
                    *history,
                ]
        return PreparedAnswer(
            study_context=study_context,
            requested_effort=reasoning_effort,
            plan_steps=plan_steps,
            conversation=conversation,
            assistant_message=assistant_message,
            agent_run=agent_run,
            evidence=evidence,
            generation_evidence=generation_evidence,
            context_budget=context_budget,
            route=route,
            provider=provider,
            history=[*history, ChatTurn(role="user", content=content)],
            explain_retrieval=explain_retrieval,
            answer_started_at=perf_counter(),
            review_detail=review_detail,
            usage=current_usage.get() or Usage(),
        )

    def explain_trace(self, prepared: PreparedAnswer) -> list[dict[str, str]]:
        """返回可审计的流程摘要，不输出模型的隐藏推理过程。"""

        route = prepared.route
        route_source = f"{route.router}，置信度 {route.confidence:.2f}"
        if route.cache_hit:
            route_source += "，命中缓存"
        trace = [
            {
                "step": "routing",
                "label": "问题路由",
                "detail": (
                    f"已选择知识库检索（{route.reason}，{route_source}）"
                    if route.requires_rag
                    else f"已跳过知识库检索（{route.reason}，{route_source}）"
                ),
            }
        ]
        if prepared.review_detail:
            trace.append(
                {"step": "verification", "label": "事实核验", "detail": prepared.review_detail}
            )
        if not route.requires_rag:
            return trace
        retrieval = self.retrieval_service
        rewrite_detail = {
            "direct": "精确问题，保留原句",
            "disabled": "未启用改写，使用原句",
            "step_back": "Step-back · 原理问题扩展",
            "hyde": "HyDE · 假设文本仅用于向量检索",
        }.get(retrieval.query_plan.strategy, f"使用 {retrieval.query_rewriter} 改写")
        if retrieval.query_plan.variant_count > 1:
            rewrite_detail += (
                f"，生成 {retrieval.query_plan.variant_count} 路查询"
                f"（子查询 {len(retrieval.query_plan.sub_queries)}、"
                f"同义词 {len(retrieval.query_plan.synonyms)}）"
            )
        if retrieval.query_rewrite_cache_hit:
            rewrite_detail += "，命中缓存"
        elif retrieval.query_rewrite_fallback:
            rewrite_detail += "，已安全回退原查询"
        trace.append({"step": "rewrite", "label": "查询改写", "detail": rewrite_detail})
        diagnostics = retrieval.diagnostics
        retrieval_detail = (
            f"{retrieval.retriever_name} 召回 {diagnostics.fused_candidates} 条候选，"
            f"最终保留 {len(prepared.evidence)} 条"
        )
        retrieval_detail += (
            "，查询向量命中缓存" if retrieval.embedding_cache_hit else "，查询向量已计算"
        )
        trace.append({"step": "retrieve", "label": "混合召回", "detail": retrieval_detail})
        if diagnostics.answerability_reason not in {"disabled", "not_run"}:
            gate_detail = {
                "lexical_support": (
                    f"检测到 {diagnostics.answerability_matched_signals} 个有效短语支持"
                ),
                "missing_value_evidence": "相关资料缺少所问百分比或版本号，无法确认",
                "missing_time_evidence": "相关资料缺少所问年份或日期，无法确认",
                "no_lexical_support": "候选未包含有效实体或短语支持，已转为证据不足拒答",
                "empty_candidates": "没有候选证据，已转为证据不足拒答",
                "graph_profile_exempt": "关系/全局问题豁免局部短语门禁",
                "insufficient_query_signals": "问题有效短语不足，保留候选交由上层约束",
            }.get(diagnostics.answerability_reason, "证据支持门已执行")
            trace.append({"step": "answerability", "label": "证据充分性", "detail": gate_detail})
        if retrieval.reranker_name:
            rerank_detail = f"使用 {retrieval.reranker_name} 重排"
            if retrieval.reranker_cache_hit:
                rerank_detail += "，命中缓存"
            elif retrieval.reranker_fallback:
                rerank_detail += "，已降级为规则排序"
            trace.append({"step": "rerank", "label": "候选重排", "detail": rerank_detail})
        if diagnostics.context_expanded:
            trace.append(
                {
                    "step": "parent_context",
                    "label": "父上下文扩展",
                    "detail": (
                        f"为 {diagnostics.context_expanded} 个子块补充同章节上下文，"
                        f"共 {diagnostics.context_characters} 字符"
                    ),
                }
            )
        if diagnostics.graph_mode != "local":
            trace.append(
                {
                    "step": "graph",
                    "label": "实体关系扩展",
                    "detail": (
                        f"{diagnostics.graph_mode} 模式匹配 "
                        f"{diagnostics.graph_matched_entities} 个实体，"
                        f"扩展 {diagnostics.graph_expanded_entities} 个邻居，覆盖 "
                        f"{diagnostics.graph_covered_documents} 篇文档"
                    ),
                }
            )
        if diagnostics.matched_communities:
            trace.append(
                {
                    "step": "community",
                    "label": "社区摘要检索",
                    "detail": (
                        f"匹配 {diagnostics.matched_communities} 个社区摘要，"
                        f"展开 {diagnostics.community_expanded_chunks} 个原始切块，覆盖 "
                        f"{diagnostics.community_covered_documents} 篇文档"
                    ),
                }
            )
        if prepared.context_budget.truncated_count:
            trace.append(
                {
                    "step": "truncate",
                    "label": "证据预算",
                    "detail": (
                        f"预算 {prepared.context_budget.max_tokens} tokens，保留 "
                        f"{prepared.context_budget.selected_count} 条证据，"
                        f"截断 {prepared.context_budget.truncated_count} 条"
                    ),
                }
            )
        trace.append(
            {
                "step": "diagnostics",
                "label": "链路指标",
                "detail": (
                    f"关键词 {diagnostics.keyword_candidates} 条 / 向量 "
                    f"{diagnostics.semantic_candidates} 条，耗时 {diagnostics.total_ms:.0f} ms"
                ),
            }
        )
        trace.append(
            {
                "step": "grounding",
                "label": "证据约束",
                "detail": (
                    f"本次回答使用 {len(prepared.generation_evidence)} 条可追溯证据"
                    if prepared.generation_evidence
                    else "当前缺少可追溯证据，将明确说明无法给出可靠结论"
                ),
            }
        )
        return trace

    def stream_answer(self, prepared: PreparedAnswer) -> Iterator[str]:
        if (
            prepared.route.requires_rag
            and not prepared.generation_evidence
            and not prepared.review_detail
        ):
            yield "当前知识库没有检索到足以支撑该问题的证据，因此无法给出可靠结论。"
            return
        fragments = prepared.provider.stream_answer(
            conversation=prepared.history,
            evidence=self._grounding_evidence(prepared.generation_evidence),
            response_mode=prepared.route.mode,
            route_reason=prepared.route.reason,
        )

        if prepared.route.requires_rag and prepared.provider.name == "openai_compatible":
            yield from verified_lines(fragments, prepared.generation_evidence)
        else:
            yield from fragments

    def complete_answer(
        self,
        session: Session,
        *,
        prepared: PreparedAnswer,
        content: str,
        stopped: bool = False,
    ) -> ConversationMessage:
        message = session.get(ConversationMessage, prepared.assistant_message.id)
        run = session.get(AgentRun, prepared.agent_run.id)
        if message is None or run is None:
            raise ResourceNotFoundError(details={"resource": "conversation_answer"})
        used = references(content)
        message.citations = [row for row in message.citations if row["citation_index"] in used]
        message.content = content
        message.state = "stopped" if stopped else "completed"
        run.state = message.state
        save_report(run, message, prepared)
        self.rag_observability.complete_answer(
            session,
            run=run,
            assistant_message=message,
            content=content,
            started_at=prepared.answer_started_at,
        )
        self.audit_repository.create(
            session,
            AuditEvent(
                workspace_id=message.workspace_id,
                actor_type="agent",
                actor_id=run.id,
                action="conversation_answer_stopped"
                if stopped
                else "conversation_answer_completed",
                target_type="conversation_message",
                target_id=message.id,
                payload={"citationCount": str(len(message.citations))},
            ),
        )
        session.commit()
        session.refresh(message)
        logger.info(
            "conversation_answer_completed",
            workspace_id=message.workspace_id,
            conversation_id=message.conversation_id,
            message_id=message.id,
            citation_count=len(message.citations),
        )
        return message

    def fail_answer(
        self,
        session: Session,
        *,
        prepared: PreparedAnswer,
        message: str,
        error_code: str = "MODEL_UNAVAILABLE",
    ) -> None:
        """在流式响应异常后持久化失败状态，防止用户看到无解释的空白消息。"""

        assistant_message = session.get(ConversationMessage, prepared.assistant_message.id)
        run = session.get(AgentRun, prepared.agent_run.id)
        if assistant_message is None or run is None:
            return
        assistant_message.citations = []
        assistant_message.state = "failed"
        assistant_message.content = (
            message if error_code == "MODEL_UNAVAILABLE" else "问答生成失败，请稍后重试。"
        )
        save_report(run, assistant_message, prepared)
        run.state = "failed"
        self.rag_observability.fail_answer(
            session,
            run=run,
            assistant_message=assistant_message,
            error_code=error_code,
            started_at=prepared.answer_started_at,
        )
        self.audit_repository.create(
            session,
            AuditEvent(
                workspace_id=assistant_message.workspace_id,
                actor_type="agent",
                actor_id=run.id,
                action="conversation_answer_failed",
                target_type="conversation_message",
                target_id=assistant_message.id,
                payload={"error": message[:200]},
            ),
        )
        session.commit()

    def get_conversation(
        self, session: Session, *, conversation_id: str, workspace_id: str
    ) -> Conversation:
        conversation = self.conversation_repository.get(
            session,
            conversation_id,
            workspace_id=workspace_id,
        )
        if conversation is None or conversation.state != "active":
            raise ResourceNotFoundError(details={"resource": "conversation"})
        return conversation

    def _history(
        self, session: Session, conversation: Conversation, workspace_id: str
    ) -> list[ChatTurn]:
        messages = self.message_repository.list_by_conversation(
            session,
            conversation_id=conversation.id,
            workspace_id=workspace_id,
        )
        return [
            ChatTurn(role=message.role, content=message.content)
            for message in messages
            if message.state == "completed" and message.content
        ]

    @staticmethod
    def _citation_snapshot(evidence: list[Evidence]) -> list[dict[str, str | float | int | bool]]:
        snapshots: list[dict[str, str | float | int | bool]] = []
        for index, item in enumerate(evidence, start=1):
            snapshot: dict[str, str | float | int] = {
                "citation_index": index,
                "source_type": item.source_type,
                "source_id": item.source_id,
                "title": item.title,
                "content": item.content,
                "locator": item.locator,
                "score": item.score,
                "source_validation_state": item.source_validation_state,
                "source_is_approved": item.source_is_approved,
                "source_trust_level": item.source_trust_level,
                "governance_availability": item.governance_availability,
                "conflict_state": item.conflict_state,
            }
            if item.source_url:
                snapshot["source_url"] = item.source_url
            snapshots.append(snapshot)
        return snapshots

    @staticmethod
    def _grounding_evidence(evidence: list[Evidence]) -> list[GroundingEvidence]:
        return [
            GroundingEvidence(
                citation_index=index,
                title=item.title,
                content=item.content,
                locator=item.locator,
                source_url=item.source_url,
            )
            for index, item in enumerate(evidence, start=1)
        ]


def matches_title(session: Session, conversation: Conversation, question: str) -> bool:
    if question.startswith("/") or question.strip() == "本库近七天提问统计":
        return False
    for source, status in ((Note, "active"), (Document, "indexed")):
        # 只核对本库有效标题，不将标题或正文交给规划模型。
        if session.scalar(
            select(source.id)
            .where(
                source.workspace_id == conversation.workspace_id,
                source.knowledge_base_id == conversation.knowledge_base_id,
                source.status == status,
                func.length(source.title) >= 2,
                literal(question.lower()).contains(func.lower(source.title)),
                ~source.title.contains("%"),
                ~source.title.contains("_"),
            )
            .limit(1)
        ):
            return True
    return False


def needs_sources(question: str) -> bool:
    markers = (
        *HybridQueryRouter.force_rag_markers,
        "课件",
        "讲义",
        "资料",
        "笔记",
        "文档",
        "知识库",
        "本库",
        "教材",
        "评分",
        "考核",
        "作业",
        "平时成绩",
        "期末成绩",
        "课程设计",
        "提交",
        "截止",
        "学分",
        "考试范围",
        "实验报告",
    )
    return any(word in question for word in markers) and question.strip() != "本库近七天提问统计"


def save_report(run: AgentRun, message: ConversationMessage, prepared: PreparedAnswer) -> None:
    if getattr(prepared.provider, "called", False):
        for usage in getattr(prepared.provider, "previous_usage", []):
            prepared.usage.record(usage)
        prepared.usage.record(getattr(prepared.provider, "usage", None))
    source = (
        "library"
        if prepared.route.requires_rag or prepared.review_detail
        else (
            "tool"
            if prepared.study_context and prepared.study_context.get("tool")
            else "model"
            if getattr(prepared.provider, "called", False)
            else "local"
        )
    )
    run.output_json = {
        "answerSource": "tool" if prepared.plan_steps else source,
        "planSteps": prepared.plan_steps,
        "reasoningEffort": getattr(prepared.provider, "effort", prepared.requested_effort)
        if getattr(prepared.provider, "called", False)
        or prepared.plan_steps
        or (prepared.provider.name == "grounded_selection" and prepared.usage.calls)
        else None,
        **(run.output_json or {}),
        "messageId": message.id,
        "usage": prepared.usage.result(),
        "chatMode": prepared.study_context is not None,
        "contextInfo": prepared.study_context,
    }
