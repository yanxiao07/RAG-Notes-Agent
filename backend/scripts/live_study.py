"""显式运行时只发送内置合成题，仅读取默认工作区模型设置。"""

import argparse
import json
from time import perf_counter

from app.agent.llm import OpenAICompatibleLLM
from app.application.configuration_service import ConfigurationService
from app.core.chat_usage import Usage, current_usage
from app.core.config import get_settings
from app.core.database import SessionLocal, set_workspace_scope
from app.extensions.contracts import ChatTurn, GroundingEvidence
from app.rag.query_rewrite import QueryRewriter
from scripts.course_baseline import ROOT


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--retry-expansions", action="store_true")
    parser.add_argument("--ui", action="store_true")
    args = parser.parse_args()
    retry = args.retry_expansions
    wid = get_settings().default_workspace_id
    with SessionLocal() as session:
        set_workspace_scope(session, wid)
        config = ConfigurationService().resolve_settings(session, workspace_id=wid)
    settings = config.model_copy(
        update={
            "llm_max_output_tokens": 600,
            "model_retry_attempts": 0,
            "query_rewrite_enabled": True,
            "query_rewrite_multi_query_enabled": True,
            "query_rewrite_timeout_seconds": 45,
        }
    )
    if args.ui:
        model = OpenAICompatibleLLM(settings)
        question = (
            "三周阅读量依次为 12、18、15 页。用可交互的趋势图展示，"
            "再出一道能点击作答的单选题测试我能否看懂这组数据。"
        )
        answer = "".join(
            model.stream_answer(
                conversation=[ChatTurn("user", question)],
                evidence=[],
                response_mode="direct",
                route_reason="study_chat",
            )
        )
        usage = Usage()
        usage.record(model.usage)
        print(usage.result(), answer[:500])
        (ROOT / "live-ui.json").write_text(
            json.dumps(
                dict(
                    query=question, content=answer, usage=usage.result(), model=settings.llm_model
                ),
                ensure_ascii=False,
                indent=2,
            )
            + "\n",
            "utf8",
        )
        return
    rows = json.loads((ROOT / "live-study.json").read_text("utf8"))["results"] if retry else []
    for kind, q in [
        (
            "chat",
            "请用 Markdown 表格列出 I0 经 a 到 I1，I1 经 b 到 I1 两条转移，"
            "并用 graph-json 画出对应 DFA。无需解释。",
        ),
        ("rag", "缓存淘汰策略是什么？"),
        ("step_back", "为什么学习率过大时损失会上下振荡？"),
        ("hyde", "模型训练集上表现很好，换一批数据就很差，怎么回事？"),
    ]:
        if retry and kind in ("chat", "rag"):
            continue
        usage = Usage()
        token = current_usage.set(usage)
        start = perf_counter()
        try:
            if kind in ("chat", "rag"):
                model = OpenAICompatibleLLM(settings)
                source = "实验缓存采用最近最少使用策略。"
                answer = "".join(
                    model.stream_answer(
                        conversation=[ChatTurn("user", q)],
                        evidence=[]
                        if kind == "chat"
                        else [GroundingEvidence(1, "实验讲义", source, "test")],
                        response_mode="direct" if kind == "chat" else "rag",
                        route_reason="study_chat" if kind == "chat" else "knowledge_request",
                    )
                )
                usage.record(model.usage)
                ok = (
                    "graph-json" in answer and "|" in answer
                    if kind == "chat"
                    else source.rstrip("。") in answer and "[1]" in answer
                )
            else:
                plan = QueryRewriter(settings, cache=None).plan(query=q, workspace_id="synthetic")
                ok = plan.strategy == kind and plan.variant_count == 2 and not plan.fallback
                answer = plan.hypothesis or plan.queries[-1]
                print(answer[:160])
            row = dict(
                kind=kind, ok=ok, ms=round((perf_counter() - start) * 1000), usage=usage.result()
            )
            print(row, flush=True)
            if kind == "chat" and ok:
                (ROOT / "study-example.md").write_text(answer, "utf8")
            rows.append(row)
        except Exception as exc:
            print(kind, type(exc).__name__, flush=True)
            rows.append(dict(kind=kind, ok=False, error=type(exc).__name__))
            if kind == "chat":
                break
        finally:
            current_usage.reset(token)
    (ROOT / "live-study.json").write_text(
        json.dumps(dict(model=settings.llm_model, results=rows), indent=2) + "\n", "utf8"
    )


if __name__ == "__main__":
    main()
