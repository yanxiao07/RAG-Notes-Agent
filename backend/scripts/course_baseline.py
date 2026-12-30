"""在各自的 SQLite 内存库回放固定合成样本，不使用工作区配置或模型网关。"""

import argparse
import hashlib
import json
from dataclasses import asdict
from math import ceil
from pathlib import Path
from statistics import median
from time import perf_counter

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.application.embedding_service import EmbeddingService
from app.core.database import Base
from app.domain.knowledge.models import Document, DocumentChunk, KnowledgeBase
from app.domain.workspace import Workspace
from app.extensions.builtin import MarkdownFileParser, StructuredChunker
from app.extensions.contracts import EmbeddingProvider
from app.rag.answerability import RetrievalAnswerabilityGate
from app.rag.embeddings import HashingEmbeddingProvider
from app.rag.evaluation import EvaluationCase, evaluate_case, summarize
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.metadata_boost import MetadataBoostPolicy
from app.rag.rerank import RuleReranker
from app.rag.retrieval import Evidence, LocalHybridRetriever

ROOT = Path(__file__).resolve().parents[1] / "evaluations"


def supported(case: EvaluationCase, hits: list[Evidence]) -> bool:
    # 严格代理指标，关键词只从金标准文档命中的片段中取。
    selected = [h for h in hits if h.title in case.expected_source_titles]
    return (
        bool(selected and case.required_keywords)
        and set(case.expected_source_titles) == {h.title for h in selected}
        and all(
            any(k.casefold() in h.content.casefold() for h in selected)
            for k in case.required_keywords
        )
    )


def index(session: Session, provider: EmbeddingProvider, docs: list[dict[str, str]]) -> int:
    session.add(Workspace(id="w", name="offline"))
    session.add(KnowledgeBase(id="k", name="offline", workspace_id="w"))
    service = EmbeddingService(provider, expected_dimensions=provider.dimensions)
    total = 0
    for row in docs:
        doc = Document(
            id=row["id"],
            workspace_id="w",
            knowledge_base_id="k",
            title=row["title"],
            raw_content=row["content"],
            status="indexed",
            source_type="markdown",
        )
        session.add(doc)
        parsed = MarkdownFileParser().parse(title=doc.title, content=doc.raw_content)
        for chunk in StructuredChunker().chunk(parsed):
            session.add(
                DocumentChunk(
                    id=f"{doc.id}-{chunk.ordinal}",
                    document_id=doc.id,
                    workspace_id="w",
                    ordinal=chunk.ordinal,
                    content=chunk.content,
                    metadata_json=chunk.metadata,
                )
            )
        session.flush()
        total += service.index_document(session, document=doc)
    session.commit()
    return total


def run_group(
    provider: EmbeddingProvider, docs: list[dict[str, str]], cases: list[EvaluationCase], mode: str
) -> dict:
    if mode not in {"dense", "hybrid", "rerank"}:
        raise ValueError(mode)
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    retriever = LocalHybridRetriever(provider, metadata_boost=MetadataBoostPolicy(enabled=False))
    metrics = []
    rows = []
    durations = []
    total = 0
    with Session(engine) as session:
        chunks = index(session, provider, docs)
        for case in cases:
            start = perf_counter()
            if mode == "dense":
                hits = retriever._semantic_retrieve(
                    session,
                    knowledge_base_id="k",
                    workspace_id="w",
                    query=case.query,
                    limit=15,
                    embedding_revision=1,
                )
            else:
                hits = retriever.retrieve(
                    session, knowledge_base_id="k", workspace_id="w", query=case.query, limit=15
                )
                if mode == "rerank":
                    hits = RuleReranker().rerank(query=case.query, candidates=hits, limit=5)
            hits = hits[:5]
            decision = RetrievalAnswerabilityGate.decide(
                query=case.query, evidences=hits, enabled=True, query_profile="local"
            )
            durations.append((perf_counter() - start) * 1000)
            raw = [h.locator for h in hits]
            if not decision.is_answerable:
                hits = []
            total += len(hits)
            result = evaluate_case(case, hits)
            metrics.append(result)
            rows.append(
                dict(
                    id=case.id,
                    locators_before_gate=raw,
                    gate=decision.reason,
                    supported=supported(case, hits),
                    **asdict(result),
                )
            )
    engine.dispose()
    return dict(
        provider=provider.name,
        model=provider.model_name,
        dimensions=provider.dimensions,
        mode=mode,
        fallback=False,
        chunks=chunks,
        summary=asdict(summarize(metrics, retrieved_count=total)),
        supported_count=sum(r["supported"] for r in rows),
        median_ms=round(median(durations), 2),
        p95_ms=round(sorted(durations)[ceil(0.95 * len(durations)) - 1], 2),
        results=rows,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "course-baseline.json")
    args = parser.parse_args()
    corpus = ROOT / "synthetic-enterprise-corpus.json"
    questions = ROOT / "synthetic-enterprise-rag-cases.json"
    docs = json.loads(corpus.read_text("utf-8-sig"))
    cases = [
        EvaluationCase(
            x["id"],
            x["query"],
            tuple(x.get("expectedSourceTitles", [])),
            tuple(x.get("requiredKeywords", [])),
            expected_answerability=x.get("expectedAnswerability", "grounded"),
        )
        for x in json.loads(questions.read_text("utf-8-sig"))
    ]
    bge = LocalBGE(MODEL, 512)
    groups = []
    for provider, mode in [
        (HashingEmbeddingProvider(256), "dense"),
        (bge, "dense"),
        (bge, "hybrid"),
        (bge, "rerank"),
    ]:
        group = run_group(provider, docs, cases, mode)
        print({k: v for k, v in group.items() if k != "results"})
        groups.append(group)
    report = dict(
        model_revision=REVISION,
        sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (corpus, questions)},
        documents=len(docs),
        top_k=5,
        gate="local",
        reranker="rule",
        groups=groups,
    )
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8")


if __name__ == "__main__":
    main()
