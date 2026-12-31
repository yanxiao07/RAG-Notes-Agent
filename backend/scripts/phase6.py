"""冻结语料和问题，比较五种检索方式，共用混合候选。"""

import hashlib
import json
from math import ceil, log2
from statistics import mean, median
from time import perf_counter

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import Base
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.local_reranker import HASHES, LocalCrossEncoder
from app.rag.metadata_boost import MetadataBoostPolicy
from app.rag.rerank import RuleReranker
from app.rag.retrieval import LocalHybridRetriever
from scripts.course_baseline import ROOT, index


def main() -> None:
    corpus = ROOT / "synthetic-enterprise-corpus.json"
    questions = ROOT / "synthetic-enterprise-rag-cases.json"
    verification = ROOT / "course-verification-cases.json"
    digests = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (corpus, questions, verification)
    }
    if digests != json.loads((ROOT / "phase6-lock.json").read_text("utf8")):
        raise ValueError("evaluation corpus changed")
    docs = json.loads(corpus.read_text("utf-8-sig"))
    cases = json.loads(questions.read_text("utf-8-sig"))
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    provider = LocalBGE(MODEL, 512)
    retriever = LocalHybridRetriever(provider, metadata_boost=MetadataBoostPolicy(enabled=False))
    local = LocalCrossEncoder(Settings().local_reranker_dir)
    local.scores("预热", ["测试"])
    rows = []
    names = ["keyword", "dense", "hybrid", "rule", "cross"]
    with Session(engine) as session:
        index(session, provider, docs)
        for case in cases:
            if case.get("expectedAnswerability") == "no_answer":
                continue
            gold = set(case["expectedSourceTitles"])
            query = case["query"]
            outputs = {}
            pool = []
            for name in names:
                start = perf_counter()
                if name in ("rule", "cross"):
                    ranker = local if name == "cross" else RuleReranker()
                    hits = ranker.rerank(query=query, candidates=pool, limit=5)
                elif name == "dense":
                    hits = retriever._semantic_retrieve(
                        session,
                        knowledge_base_id="k",
                        workspace_id="w",
                        query=query,
                        limit=15,
                        embedding_revision=1,
                    )
                elif name == "keyword":
                    hits = retriever.keyword_retriever.retrieve(
                        session, knowledge_base_id="k", workspace_id="w", query=query, limit=15
                    )
                else:
                    pool = retriever.retrieve(
                        session, knowledge_base_id="k", workspace_id="w", query=query, limit=15
                    )
                    hits = pool
                ms = (perf_counter() - start) * 1000
                if name in ("rule", "cross"):
                    ms += outputs["hybrid"]["ms"]
                titles = [h.title for h in hits[:5]]
                ranks = [
                    i for i, t in enumerate(titles, 1) if t in gold and t not in titles[: i - 1]
                ]
                outputs[name] = dict(
                    ms=round(ms, 3),
                    top1=1 in ranks,
                    recall=len(ranks) / len(gold),
                    mrr=1 / ranks[0] if ranks else 0,
                    ndcg=sum(1 / log2(i + 1) for i in ranks)
                    / sum(1 / log2(i + 2) for i in range(min(5, len(gold)))),
                    titles=titles,
                )
            rows.append(dict(id=case["id"], query=query, expected=sorted(gold), results=outputs))
    summary = {}
    for name in names:
        times = sorted(r["results"][name]["ms"] for r in rows)
        summary[name] = {
            **{
                k: round(mean(r["results"][name][k] for r in rows), 4)
                for k in ("top1", "recall", "mrr", "ndcg")
            },
            "p50": round(median(times), 2),
            "p95": round(times[ceil(len(times) * 0.95) - 1], 2),
        }
    print(summary)
    report = dict(
        sha256=digests,
        revision=REVISION,
        weights=HASHES,
        summary=summary,
        excluded=len(cases) - len(rows),
        rows=rows,
    )
    (ROOT / "phase6.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8"
    )


if __name__ == "__main__":
    main()
