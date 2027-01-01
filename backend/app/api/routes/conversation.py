"""会话问答 API：普通资源查询与 SSE 生成流分离。"""

import json
import re
from collections.abc import Iterator, Mapping
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent.notebook import NoteOptions, notebook
from app.agent.tutor import LessonRequest, teach
from app.api.idempotency import (
    IdempotencyKeyHeader,
    begin_idempotent_request,
    complete_idempotent_request,
    release_idempotent_request,
    replay_response,
)
from app.api.schemas.conversation import (
    AnswerFeedbackResponse,
    BranchRequest,
    ChatUsage,
    CitationResponse,
    ConversationListResponse,
    ConversationMessageListResponse,
    ConversationMessageResponse,
    ConversationResponse,
    CreateConversationMessageRequest,
    CreateConversationRequest,
    CreateFeedbackEvaluationCaseRequest,
    CreateFeedbackKnowledgeDraftRequest,
    EvidenceCoverage,
    FeedbackEvaluationCaseListResponse,
    FeedbackEvaluationCaseResponse,
    FeedbackKnowledgeDraftListResponse,
    FeedbackKnowledgeDraftResponse,
    FeedbackTriageListResponse,
    FeedbackTriageResponse,
    HistorySearch,
    ReviewFeedbackEvaluationCaseRequest,
    ReviewFeedbackKnowledgeDraftRequest,
    ReviewFeedbackTriageRequest,
    StopRequest,
    StudyContext,
    SubmitAnswerFeedbackRequest,
    SubmitAnswerFeedbackResponse,
    UpdateConversationRequest,
)
from app.application.configuration_service import ConfigurationService
from app.application.conversation_service import ConversationService, PreparedAnswer
from app.application.feedback_learning_service import FeedbackLearningService
from app.application.feedback_service import FeedbackService
from app.application.knowledge_service import KnowledgeService
from app.core.chat_gateway import discover, supported_efforts
from app.core.chat_usage import Usage, current_usage
from app.core.database import get_session
from app.core.errors import AppError, AuthorizationError, ProcessingError
from app.core.logging import get_logger
from app.core.workspace import WorkspaceDependency, require_workspace_role
from app.domain.agent.models import (
    AgentRun,
    AnswerFeedback,
    Conversation,
    ConversationMessage,
    FeedbackEvaluationCase,
    FeedbackKnowledgeDraft,
    FeedbackTriage,
)
from app.rag.citation_check import references, source_sentences

router = APIRouter(tags=["Conversations"])
logger = get_logger(__name__)
SessionDependency = Annotated[Session, Depends(get_session)]


def to_conversation_response(conversation: Conversation) -> ConversationResponse:
    return ConversationResponse.model_validate(conversation, from_attributes=True)


@router.get("/assistant-options")
def assistant_options(session: SessionDependency, workspace: WorkspaceDependency):
    settings = ConfigurationService().resolve_settings(session, workspace_id=workspace.workspace_id)
    discover(settings)
    return {"model": settings.llm_model, "efforts": supported_efforts(settings)}


def to_message_response(
    message: ConversationMessage, report: dict[str, object] | None = None
) -> ConversationMessageResponse:
    result = ConversationMessageResponse.model_validate(message, from_attributes=True)
    if result.state not in ("completed", "failed", "stopped") or result.role != "assistant":
        return result
    if report:
        if report.get("coverage"):
            result.coverage = EvidenceCoverage.model_validate(report["coverage"])
        if report.get("usage"):
            result.usage = ChatUsage.model_validate(report["usage"])
        if report.get("contextInfo"):
            result.context_info = StudyContext.model_validate(report["contextInfo"])
        for key, attr in (
            ("answerSource", "answer_source"),
            ("reasoningEffort", "reasoning_effort"),
        ):
            if isinstance(report.get(key), str):
                setattr(result, attr, report[key])
        steps = report.get("planSteps")
        if isinstance(steps, list):
            result.plan_steps = [s for s in steps if isinstance(s, str)]
        result.chat_mode = bool(report.get("chatMode"))
    by_number = {item.citation_index: item for item in result.citations}
    positions = (report or {}).get("quotePositions")
    if isinstance(positions, dict) and positions:
        for index, citation in by_number.items():
            selected = positions.get(str(index), [])
            if isinstance(selected, list):
                citation.quotes = [
                    line
                    for i, line in enumerate(source_sentences(citation.content))
                    if i in selected
                ]
        return result
    # 仅用当时的引用快照定位逐字原句，不回查可能已更新的正文。
    for line in result.content.splitlines():
        end = re.search(r"\[(\d{1,5})\]\s*$", line)
        if not end:
            continue
        item = by_number.get(int(end[1]))
        if not item:
            continue
        claim = line[: end.start()].strip().removeprefix("- ").strip()
        for part in re.split(r"[。！？!?；;\n]|(?<!\d)\.(?=\s|$)", item.content):
            sentence = part.strip()
            display = re.sub(r"\[(\d+)\]", r"［\1］", sentence)
            if (
                sentence
                and (claim == display or claim.partition("：")[2] == display)
                and sentence not in item.quotes
            ):
                item.quotes.append(sentence)
    return result


def to_feedback_response(feedback: AnswerFeedback) -> AnswerFeedbackResponse:
    return AnswerFeedbackResponse.model_validate(feedback, from_attributes=True)


def to_triage_response(triage: FeedbackTriage) -> FeedbackTriageResponse:
    return FeedbackTriageResponse.model_validate(triage, from_attributes=True)


def to_knowledge_draft_response(draft: FeedbackKnowledgeDraft) -> FeedbackKnowledgeDraftResponse:
    return FeedbackKnowledgeDraftResponse.model_validate(draft, from_attributes=True)


def to_evaluation_case_response(case: FeedbackEvaluationCase) -> FeedbackEvaluationCaseResponse:
    return FeedbackEvaluationCaseResponse.model_validate(case, from_attributes=True)


def require_triage_role(workspace: WorkspaceDependency) -> None:
    try:
        require_workspace_role(workspace, minimum="approver")
    except AuthorizationError as exc:
        raise AuthorizationError(message="当前角色没有反馈分诊权限。") from exc


@router.post(
    "/conversations",
    response_model=ConversationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_conversation(
    payload: CreateConversationRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> ConversationResponse:
    conversation = ConversationService().create_conversation(
        session,
        knowledge_base_id=payload.knowledge_base_id,
        title=payload.title,
        workspace_id=workspace.workspace_id,
    )
    return to_conversation_response(conversation)


@router.get(
    "/knowledge-bases/{knowledge_base_id}/conversations",
    response_model=ConversationListResponse,
)
def list_conversations(
    knowledge_base_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=30, ge=1, le=100),
) -> ConversationListResponse:
    conversations = ConversationService().list_conversations(
        session,
        knowledge_base_id=knowledge_base_id,
        workspace_id=workspace.workspace_id,
        limit=limit + 1,
        offset=offset,
    )
    return ConversationListResponse(
        has_more=len(conversations) > limit,
        items=[to_conversation_response(item) for item in conversations[:limit]],
    )


@router.patch("/conversations/{conversation_id}", response_model=ConversationResponse)
def update_conversation(
    conversation_id: str,
    payload: UpdateConversationRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> ConversationResponse:
    conversation = ConversationService().update_conversation(
        session,
        conversation_id=conversation_id,
        pinned=payload.pinned,
        title=payload.title,
        workspace_id=workspace.workspace_id,
    )
    return to_conversation_response(conversation)


@router.post("/knowledge-bases/{knowledge_base_id}/conversation-search")
def search_history(
    knowledge_base_id: str,
    payload: HistorySearch,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> list[str]:
    term = payload.query.strip()
    if not term:
        return []
    return list(
        session.scalars(
            select(Conversation.id).where(
                Conversation.workspace_id == workspace.workspace_id,
                Conversation.knowledge_base_id == knowledge_base_id,
                Conversation.state == "active",
                Conversation.messages.any(
                    (ConversationMessage.workspace_id == workspace.workspace_id)
                    & ConversationMessage.content.icontains(term, autoescape=True)
                ),
            )
        )
    )


def _message_reports(session: Session, workspace_id: str, conversation_id: str):
    records = session.scalars(
        select(AgentRun.output_json).where(
            AgentRun.workspace_id == workspace_id,
            AgentRun.conversation_id == conversation_id,
            AgentRun.state.in_(("completed", "failed", "stopped")),
            AgentRun.policy_version.like("qa-v2-%"),
            AgentRun.output_json.is_not(None),
        )
    )
    return {
        row["messageId"]: row for row in records if row and isinstance(row.get("messageId"), str)
    }


@router.post("/conversations/{conversation_id}/branch")
def branch(
    conversation_id: str,
    payload: BranchRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> ConversationResponse:
    service = ConversationService()
    wid = workspace.workspace_id
    parent = service.get_conversation(session, conversation_id=conversation_id, workspace_id=wid)
    messages = service.list_messages(session, conversation_id=conversation_id, workspace_id=wid)
    end = len(messages)
    if payload.before is not None:
        end = next(
            (i for i, m in enumerate(messages) if m.id == payload.before and m.role == "user"), -1
        )
    if end < 0 or any(m.state == "streaming" for m in messages[:end]):
        raise ProcessingError(message="分支位置不可用，请刷新后重试。")
    turn = 1 + sum(m.role == "user" for m in messages[:end])
    child = Conversation(
        workspace_id=wid,
        knowledge_base_id=parent.knowledge_base_id,
        title=("分支 · " + parent.title.removeprefix("分支 · "))[:240],
        parent_id=parent.id,
        fork_turn=turn,
    )
    session.add(child)
    session.flush()
    reports = _message_reports(session, wid, conversation_id) if end else {}
    for m in messages[:end]:
        report = reports.get(m.id) or m.render_snapshot or {}
        display = {
            k: report[k]
            for k in (
                "chatMode",
                "quotePositions",
                "coverage",
                "answerSource",
                "reasoningEffort",
                "planSteps",
            )
            if k in report
        }
        session.add(
            ConversationMessage(
                workspace_id=wid,
                conversation_id=child.id,
                role=m.role,
                content=m.content,
                state=m.state,
                citations=m.citations,
                render_snapshot=display or None,
                provider_name=m.provider_name,
                model_name=m.model_name,
                created_at=m.created_at,
            )
        )
    session.commit()
    session.refresh(child)
    return to_conversation_response(child)


@router.post("/conversations/{conversation_id}/stop")
def stop(
    conversation_id: str,
    payload: StopRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
):
    message = session.scalar(
        select(ConversationMessage)
        .where(
            ConversationMessage.workspace_id == workspace.workspace_id,
            ConversationMessage.conversation_id == conversation_id,
            ConversationMessage.id == payload.message_id,
            ConversationMessage.role == "assistant",
            ConversationMessage.state == "streaming",
        )
        .with_for_update()
    )
    if not message:
        raise ProcessingError(message="该回答已结束或不可用。")
    message.state = "stopped"
    session.commit()
    return {"stopped": True}


@router.delete("/conversations/{conversation_id}", response_model=ConversationResponse)
def archive_conversation(
    conversation_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> ConversationResponse:
    conversation = ConversationService().archive_conversation(
        session,
        conversation_id=conversation_id,
        workspace_id=workspace.workspace_id,
    )
    return to_conversation_response(conversation)


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=ConversationMessageListResponse,
)
def list_messages(
    conversation_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> ConversationMessageListResponse:
    messages = ConversationService().list_messages(
        session,
        conversation_id=conversation_id,
        workspace_id=workspace.workspace_id,
    )
    reports = _message_reports(session, workspace.workspace_id, conversation_id)
    return ConversationMessageListResponse(
        items=[
            to_message_response(item, reports.get(item.id) or item.render_snapshot)
            for item in messages
        ]
    )


@router.put(
    "/conversation-messages/{assistant_message_id}/feedback",
    response_model=SubmitAnswerFeedbackResponse,
)
def submit_answer_feedback(
    assistant_message_id: str,
    payload: SubmitAnswerFeedbackRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> SubmitAnswerFeedbackResponse:
    feedback, triage = FeedbackService().submit(
        session,
        assistant_message_id=assistant_message_id,
        sentiment=payload.sentiment,
        reason_code=payload.reason_code,
        workspace_id=workspace.workspace_id,
    )
    return SubmitAnswerFeedbackResponse(
        feedback=to_feedback_response(feedback),
        triage=to_triage_response(triage) if triage is not None else None,
    )


@router.get(
    "/knowledge-bases/{knowledge_base_id}/feedback-triage",
    response_model=FeedbackTriageListResponse,
)
def list_feedback_triage(
    knowledge_base_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    state_filter: str | None = Query(default=None, alias="state"),
    limit: int = Query(default=50, ge=1, le=100),
) -> FeedbackTriageListResponse:
    items = FeedbackService().list_triage(
        session,
        knowledge_base_id=knowledge_base_id,
        state=state_filter,
        workspace_id=workspace.workspace_id,
        limit=limit,
    )
    return FeedbackTriageListResponse(items=[to_triage_response(item) for item in items])


@router.patch("/feedback-triage/{triage_id}", response_model=FeedbackTriageResponse)
def review_feedback_triage(
    triage_id: str,
    payload: ReviewFeedbackTriageRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> FeedbackTriageResponse:
    require_triage_role(workspace)
    triage = FeedbackService().review_triage(
        session,
        triage_id=triage_id,
        state=payload.state,
        resolution_target=payload.resolution_target,
        reviewer_id=workspace.actor_id,
        workspace_id=workspace.workspace_id,
    )
    return to_triage_response(triage)


@router.get(
    "/knowledge-bases/{knowledge_base_id}/feedback-knowledge-drafts",
    response_model=FeedbackKnowledgeDraftListResponse,
)
def list_feedback_knowledge_drafts(
    knowledge_base_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    state_filter: str | None = Query(default=None, alias="state"),
    limit: int = Query(default=50, ge=1, le=100),
) -> FeedbackKnowledgeDraftListResponse:
    items = FeedbackLearningService().list_knowledge_drafts(
        session,
        knowledge_base_id=knowledge_base_id,
        state=state_filter,
        workspace_id=workspace.workspace_id,
        limit=limit,
    )
    return FeedbackKnowledgeDraftListResponse(
        items=[to_knowledge_draft_response(item) for item in items]
    )


@router.post(
    "/feedback-knowledge-drafts",
    response_model=FeedbackKnowledgeDraftResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_feedback_knowledge_draft(
    payload: CreateFeedbackKnowledgeDraftRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    idempotency_key: IdempotencyKeyHeader = None,
) -> FeedbackKnowledgeDraftResponse | JSONResponse:
    context = begin_idempotent_request(
        session,
        workspace_id=workspace.workspace_id,
        operation_scope="feedback:knowledge-draft:create",
        idempotency_key=idempotency_key,
        request_payload=payload.model_dump(mode="json"),
    )
    replay = replay_response(context)
    if replay is not None:
        return replay
    try:
        draft = FeedbackLearningService().create_knowledge_draft(
            session,
            feedback_triage_id=payload.feedback_triage_id,
            title=payload.title,
            content=payload.content,
            actor_id=workspace.actor_id,
            actor_role=workspace.actor_role,
            workspace_id=workspace.workspace_id,
            commit=context is None,
        )
        response = to_knowledge_draft_response(draft)
        complete_idempotent_request(session, context, response, status_code=status.HTTP_201_CREATED)
        return response
    except Exception:
        release_idempotent_request(session, context)
        raise


@router.post(
    "/feedback-knowledge-drafts/{draft_id}/review",
    response_model=FeedbackKnowledgeDraftResponse,
)
def review_feedback_knowledge_draft(
    draft_id: str,
    payload: ReviewFeedbackKnowledgeDraftRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    idempotency_key: IdempotencyKeyHeader = None,
) -> FeedbackKnowledgeDraftResponse | JSONResponse:
    context = begin_idempotent_request(
        session,
        workspace_id=workspace.workspace_id,
        operation_scope="feedback:knowledge-draft:review",
        idempotency_key=idempotency_key,
        request_payload={"draftId": draft_id, **payload.model_dump(mode="json")},
    )
    replay = replay_response(context)
    if replay is not None:
        return replay
    try:
        draft = FeedbackLearningService().review_knowledge_draft(
            session,
            draft_id=draft_id,
            decision=payload.decision,
            actor_id=workspace.actor_id,
            actor_role=workspace.actor_role,
            workspace_id=workspace.workspace_id,
            commit=context is None,
        )
        response = to_knowledge_draft_response(draft)
        complete_idempotent_request(session, context, response, status_code=status.HTTP_200_OK)
        return response
    except Exception:
        release_idempotent_request(session, context)
        raise


@router.get(
    "/knowledge-bases/{knowledge_base_id}/feedback-evaluation-cases",
    response_model=FeedbackEvaluationCaseListResponse,
)
def list_feedback_evaluation_cases(
    knowledge_base_id: str,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    state_filter: str | None = Query(default=None, alias="state"),
    limit: int = Query(default=50, ge=1, le=100),
) -> FeedbackEvaluationCaseListResponse:
    items = FeedbackLearningService().list_evaluation_cases(
        session,
        knowledge_base_id=knowledge_base_id,
        state=state_filter,
        workspace_id=workspace.workspace_id,
        limit=limit,
    )
    return FeedbackEvaluationCaseListResponse(
        items=[to_evaluation_case_response(item) for item in items]
    )


@router.post(
    "/feedback-evaluation-cases",
    response_model=FeedbackEvaluationCaseResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_feedback_evaluation_case(
    payload: CreateFeedbackEvaluationCaseRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    idempotency_key: IdempotencyKeyHeader = None,
) -> FeedbackEvaluationCaseResponse | JSONResponse:
    context = begin_idempotent_request(
        session,
        workspace_id=workspace.workspace_id,
        operation_scope="feedback:evaluation-case:create",
        idempotency_key=idempotency_key,
        request_payload=payload.model_dump(mode="json"),
    )
    replay = replay_response(context)
    if replay is not None:
        return replay
    try:
        case = FeedbackLearningService().create_evaluation_case(
            session,
            feedback_triage_id=payload.feedback_triage_id,
            query=payload.query,
            expected_source_titles=payload.expected_source_titles,
            required_keywords=payload.required_keywords,
            limit=payload.limit,
            actor_id=workspace.actor_id,
            actor_role=workspace.actor_role,
            workspace_id=workspace.workspace_id,
            commit=context is None,
        )
        response = to_evaluation_case_response(case)
        complete_idempotent_request(session, context, response, status_code=status.HTTP_201_CREATED)
        return response
    except Exception:
        release_idempotent_request(session, context)
        raise


@router.post(
    "/feedback-evaluation-cases/{case_id}/review",
    response_model=FeedbackEvaluationCaseResponse,
)
def review_feedback_evaluation_case(
    case_id: str,
    payload: ReviewFeedbackEvaluationCaseRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
    idempotency_key: IdempotencyKeyHeader = None,
) -> FeedbackEvaluationCaseResponse | JSONResponse:
    context = begin_idempotent_request(
        session,
        workspace_id=workspace.workspace_id,
        operation_scope="feedback:evaluation-case:review",
        idempotency_key=idempotency_key,
        request_payload={"caseId": case_id, **payload.model_dump(mode="json")},
    )
    replay = replay_response(context)
    if replay is not None:
        return replay
    try:
        case = FeedbackLearningService().review_evaluation_case(
            session,
            case_id=case_id,
            decision=payload.decision,
            actor_id=workspace.actor_id,
            actor_role=workspace.actor_role,
            workspace_id=workspace.workspace_id,
            commit=context is None,
        )
        response = to_evaluation_case_response(case)
        complete_idempotent_request(session, context, response, status_code=status.HTTP_200_OK)
        return response
    except Exception:
        release_idempotent_request(session, context)
        raise


@router.post("/conversations/{conversation_id}/messages")
def create_message(
    conversation_id: str,
    payload: CreateConversationMessageRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
) -> StreamingResponse:
    service = ConversationService()
    token = current_usage.set(Usage())
    try:
        prepared = service.prepare_answer(
            session,
            conversation_id=conversation_id,
            content=payload.content,
            chat_mode=payload.chat_mode,
            source_mode=payload.source_mode,
            reasoning_effort=payload.reasoning_effort,
            context_turns=payload.context_turns,
            study_memory=payload.study_memory,
            explain_retrieval=payload.explain_retrieval,
            workspace_id=workspace.workspace_id,
        )
    finally:
        current_usage.reset(token)
    return StreamingResponse(
        _answer_events(service, session, prepared),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _answer_events(
    service: ConversationService, session: Session, prepared: PreparedAnswer
) -> Iterator[str]:
    """将模型增量与引用分开推送，客户端无需猜测文本中的引用边界。"""

    yield _sse_event(
        "started",
        {
            "conversationId": prepared.conversation.id,
            "assistantMessageId": prepared.assistant_message.id,
            "provider": prepared.provider.name,
            "model": prepared.provider.model_name,
            "route": prepared.route.mode,
            "routeReason": prepared.route.reason,
            "routeRouter": prepared.route.router,
            "routeConfidence": prepared.route.confidence,
            "routeCacheHit": prepared.route.cache_hit,
        },
    )
    if prepared.explain_retrieval:
        for item in service.explain_trace(prepared):
            yield _sse_event("trace", item)
    sent: set[int] = set()
    fragments: list[str] = []
    check_at = 0.0
    stopped = False
    try:
        for fragment in service.stream_answer(prepared):
            if monotonic() >= check_at:
                session.refresh(prepared.assistant_message, ["state"])
                check_at = monotonic() + 0.25
                if prepared.assistant_message.state == "stopped":
                    stopped = True
                    break
            used = references(fragment)
            for citation in prepared.assistant_message.citations:
                number = int(citation["citation_index"])
                if number in used and number not in sent:
                    sent.add(number)
                    yield _sse_event(
                        "citation",
                        CitationResponse.model_validate(citation).model_dump(
                            mode="json", by_alias=True
                        ),
                    )
            fragments.append(fragment)
            yield _sse_event("delta", {"text": fragment})
        if not stopped:
            session.refresh(prepared.assistant_message, ["state"])
            stopped = prepared.assistant_message.state == "stopped"
        completed = service.complete_answer(
            session, prepared=prepared, content="".join(fragments), stopped=stopped
        )
        yield _sse_event(
            "completed",
            to_message_response(completed, prepared.agent_run.output_json).model_dump(
                mode="json", by_alias=True
            ),
        )
    except AppError as exc:
        service.fail_answer(
            session,
            prepared=prepared,
            message=exc.message,
            error_code=exc.code,
        )
        yield _sse_event("error", {"code": exc.code, "message": exc.message})
    except Exception:
        logger.exception(
            "conversation_stream_failed",
            workspace_id=prepared.conversation.workspace_id,
            conversation_id=prepared.conversation.id,
            message_id=prepared.assistant_message.id,
        )
        service.fail_answer(
            session,
            prepared=prepared,
            message="问答模型暂时不可用，请稍后重试。",
            error_code="MODEL_UNAVAILABLE",
        )
        yield _sse_event(
            "error",
            {"code": "MODEL_UNAVAILABLE", "message": "问答模型暂时不可用，请稍后重试。"},
        )


def _sse_event(event: str, payload: Mapping[str, object]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.post("/conversations/{conversation_id}/study-note")
def draft_study_note(
    conversation_id: str,
    payload: NoteOptions,
    session: SessionDependency,
    workspace: WorkspaceDependency,
):
    service = ConversationService()
    wid = workspace.workspace_id
    conversation = service.get_conversation(
        session, conversation_id=conversation_id, workspace_id=wid
    )
    messages = service.list_messages(session, conversation_id=conversation_id, workspace_id=wid)
    settings = ConfigurationService().resolve_settings(session, workspace_id=wid)
    usage = Usage()
    token = current_usage.set(usage)
    try:
        return {
            **notebook(session, conversation, messages, payload, settings),
            "usage": usage.result(),
        }
    finally:
        current_usage.reset(token)


@router.post("/knowledge-bases/{knowledge_base_id}/tutor")
def tutor(
    knowledge_base_id: str,
    payload: LessonRequest,
    session: SessionDependency,
    workspace: WorkspaceDependency,
):
    wid = workspace.workspace_id
    KnowledgeService().get_knowledge_base(session, knowledge_base_id, workspace_id=wid)
    settings = ConfigurationService().resolve_settings(session, workspace_id=wid)
    usage = Usage()
    token = current_usage.set(usage)
    try:
        return {
            **teach(session, wid, knowledge_base_id, payload, settings),
            "usage": usage.result(),
        }
    finally:
        current_usage.reset(token)
