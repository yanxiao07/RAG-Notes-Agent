"""固定合成课程场景，比较首次检索与最多一次补检的动作、关键词及出处。"""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.agent.course_review import review
from app.core.config import Settings
from app.core.database import Base
from app.rag.citation_check import references
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.retrieval import Evidence, LocalHybridRetriever
from scripts.course_baseline import ROOT, index


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "course-verification.json")
    args = parser.parse_args()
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
        case_count=len(cases),
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        model=MODEL,
        revision=REVISION,
        passed=totals,
        results=results,
    )
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8")


if __name__ == "__main__":
    main()
