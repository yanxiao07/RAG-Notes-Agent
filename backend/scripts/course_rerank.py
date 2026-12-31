"""固定候选池的排序消融。直接调用本地模型，不使用缓存或规则降级。"""

import hashlib
import json
from math import ceil
from statistics import mean, median
from time import perf_counter

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import Base
from app.rag.evaluation import EvaluationCase, evaluate_case
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.local_reranker import HASHES, LocalCrossEncoder
from app.rag.metadata_boost import MetadataBoostPolicy
from app.rag.rerank import RuleReranker
from app.rag.retrieval import LocalHybridRetriever
from scripts.course_baseline import ROOT, index


def main() -> None:
    corpus = ROOT / "synthetic-enterprise-corpus.json"
    questions = ROOT / "synthetic-enterprise-rag-cases.json"
    docs = json.loads(corpus.read_text("utf-8-sig"))
    cases = json.loads(questions.read_text("utf-8-sig"))
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    provider = LocalBGE(MODEL, 512)
    retriever = LocalHybridRetriever(provider, metadata_boost=MetadataBoostPolicy(enabled=False))
    local = LocalCrossEncoder(Settings().local_reranker_dir)
    start = perf_counter()
    local.scores("预热", ["模型预热"])
    cold = (perf_counter() - start) * 1000
    rows = []
    groups = {"hybrid": None, "rule": RuleReranker(), "local_cross_encoder": local}
    with Session(engine) as session:
        index(session, provider, docs)
        for x in cases:
            if x.get("expectedAnswerability", "grounded") == "no_answer":
                continue
            case = EvaluationCase(
                x["id"],
                x["query"],
                tuple(x["expectedSourceTitles"]),
                tuple(x.get("requiredKeywords", [])),
            )
            start = perf_counter()
            pool = retriever.retrieve(
                session, knowledge_base_id="k", workspace_id="w", query=case.query, limit=15
            )
            retrieval_ms = (perf_counter() - start) * 1000
            if not pool:
                raise ValueError(case.id)
            outputs = {}
            for name, ranker in groups.items():
                start = perf_counter()
                hits = (
                    ranker.rerank(query=case.query, candidates=pool, limit=5)
                    if ranker
                    else pool[:5]
                )
                elapsed = (perf_counter() - start) * 1000
                metric = evaluate_case(case, hits)
                outputs[name] = dict(
                    top1=metric.top1_hit,
                    recall=metric.recall_at_k,
                    rr=metric.reciprocal_rank,
                    ms=round(elapsed, 3),
                    order=[item.locator for item in hits],
                )
            rows.append(
                dict(
                    id=case.id,
                    retrieval_ms=round(retrieval_ms, 3),
                    pool=[item.locator for item in pool],
                    results=outputs,
                )
            )
    summary = {}
    for name in groups:
        results = [row["results"][name] for row in rows]
        times = sorted(r["ms"] for r in results)
        summary[name] = {
            **{key: round(mean(r[key] for r in results), 4) for key in ("top1", "recall", "rr")},
            "median_ms": median(times),
            "p95_ms": times[ceil(len(times) * 0.95) - 1],
        }
    report = dict(
        model="bge-reranker-base",
        embedding_revision=REVISION,
        sha256={
            **HASHES,
            **{p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (corpus, questions)},
        },
        cold_ms=round(cold, 2),
        cases=len(rows),
        excluded=len(cases) - len(rows),
        summary=summary,
        rows=rows,
    )
    print(len(rows), cold, summary)
    (ROOT / "course-rerank.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8"
    )


if __name__ == "__main__":
    main()
