"""固定合成课程场景，比较首次检索与最多一次补检的动作、关键词及出处。"""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.agent.course_review import review
from app.application.retrieval_service import RetrievalService
from app.core.config import Settings
from app.core.database import Base
from app.rag.citation_check import references
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.retrieval import Evidence, LocalHybridRetriever
from scripts.course_baseline import ROOT, index


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument(
        "--service", action="store_true", help="额外启用检索服务中的动态 Top K 与证据门禁"
    )
    args = parser.parse_args()
    source = "service" if args.service else "hybrid"
    output = args.output or ROOT / (
        "course-verification-service.json" if args.service else "course-verification.json"
    )
    offline = Settings(
        database_url="sqlite:///:memory:",
        embedding_provider="local_bge",
        embedding_dimensions=512,
        embedding_model=MODEL,
        cache_enabled=False,
        query_rewrite_enabled=False,
        query_router_enabled=False,
        reranker_enabled=False,
        graph_llm_extraction_enabled=False,
        llm_provider="evidence_synthesis",
        answerability_gate_enabled=True,
        dynamic_top_k_enabled=True,
        metadata_boost_enabled=True,
        parent_child_enabled=True,
        entity_retrieval_enabled=True,
        tag_retrieval_enabled=False,
    )
    path = ROOT / "course-verification-cases.json"
    cases = json.loads(path.read_text("utf-8-sig"))
    model = LocalBGE(MODEL, 512)
    results = []
    for name, query, texts, expected, keywords in cases:
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(engine)
        docs = [dict(id=str(i), title=f"课程资料{i}", content=text) for i, text in enumerate(texts)]
        with Session(engine) as session:
            index(session, model, docs)
            retriever = LocalHybridRetriever(model)
            for steps in (1, 2):
                queries: list[str] = []

                def search(
                    question: str, queries=queries, session=session, retriever=retriever
                ) -> list[Evidence]:
                    queries.append(question)
                    if args.service:
                        return RetrievalService().search(
                            session,
                            knowledge_base_id="k",
                            workspace_id="w",
                            query=question,
                            limit=4,
                            settings_override=offline,
                        )
                    return retriever.retrieve(
                        session, workspace_id="w", knowledge_base_id="k", query=question, limit=4
                    )

                result = review(
                    query,
                    search,
                    Settings(
                        agentic_rag_enabled=True,
                        agentic_rag_max_steps=steps,
                        agentic_rag_token_budget=6000,
                        agentic_rag_max_latency_ms=12000,
                        rag_context_max_tokens=4096,
                    ),
                )
                answer = result.answer or ""
                passed = (
                    result.action == expected
                    and all(k in answer for k in keywords)
                    and references(answer) == set(range(1, len(result.supplied) + 1))
                )
                results.append(
                    dict(
                        name=name,
                        steps=steps,
                        queries=queries,
                        action=result.action,
                        expected=expected,
                        answer=answer,
                        passed=passed,
                        sources=[item.locator for item in result.supplied],
                    )
                )
        engine.dispose()
    totals = Counter(row["steps"] for row in results if row["passed"])
    print(
        totals, [(row["name"], row["steps"], row["action"]) for row in results if not row["passed"]]
    )
    report = dict(
        retrieval=source,
        case_count=len(cases),
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        model=MODEL,
        revision=REVISION,
        passed=totals,
        results=results,
    )
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8")


if __name__ == "__main__":
    main()
