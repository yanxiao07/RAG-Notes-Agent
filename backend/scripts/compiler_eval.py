"""同一份本机 DOCX、固定候选池、段落级标注。结果只保存编号，不包含原文。"""

import argparse
import csv
import hashlib
import json
from math import ceil
from pathlib import Path
from statistics import mean, median
from time import perf_counter

from docx import Document
from docx.text.paragraph import Paragraph
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import Base
from app.domain.knowledge.models import DocumentChunk
from app.extensions.builtin import DocxFileParser, StructuredChunker
from app.rag.answerability import RetrievalAnswerabilityGate
from app.rag.local_bge import MODEL, REVISION, LocalBGE
from app.rag.local_reranker import HASHES, LocalCrossEncoder
from app.rag.metadata_boost import MetadataBoostPolicy
from app.rag.rerank import RuleReranker
from app.rag.retrieval import LocalHybridRetriever
from app.rag.text_normalization import normalize_document_text
from scripts.course_baseline import ROOT, index

SOURCE = "2bc40ef717a341c0692078ae3ae4dfbc6a906cc402cf2a9d23701a98039d1f4e"
CASES = ROOT / "compiler-cases.csv"


def compact(text: str) -> str:
    return "".join(normalize_document_text(text).split())


def score(texts: list[str], gold: list[str]) -> list[int]:
    """每个参照段落首次完整出现的排名，0 表示缺失。同一片段可支持多个段落。"""
    chunks = [compact(t) for t in texts]
    return [next((i for i, t in enumerate(chunks, 1) if compact(p) in t), 0) for p in gold]


def summary(rows: list[dict]) -> dict:
    pos = [r for r in rows if r["ranks"]]
    neg = [r for r in rows if not r["ranks"]]
    durations = sorted(r["ms"] for r in rows)
    return dict(
        top1=mean(1 in r["ranks"] for r in pos),
        recall5=mean(mean(0 < x <= 5 for x in r["ranks"]) for r in pos),
        recall15=mean(mean(bool(x) for x in r["ranks"]) for r in pos),
        mrr5=mean(max((1 / x for x in r["ranks"] if 0 < x <= 5), default=0) for r in pos),
        complete5=sum(all(0 < x <= 5 for x in r["ranks"]) for r in pos),
        passed_complete5=sum(r["allow"] and all(0 < x <= 5 for x in r["ranks"]) for r in pos),
        refused=sum(not r["allow"] for r in neg),
        false_reject=sum(not r["allow"] for r in pos),
        median_ms=round(median(durations), 2),
        p95_ms=durations[ceil(len(rows) * 0.95) - 1],
    )


def run(source: Path) -> dict:
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCE:
        raise ValueError("DOCX 与标注版本不符，不能沿用段落编号")
    doc = Document(str(source))
    paragraphs = [Paragraph(p, doc).text for p in doc.element.xpath(".//w:p")]
    title = "编译原理复习资料.docx"
    parsed = DocxFileParser().parse_bytes(title=title, content=data)
    cases = list(csv.DictReader(CASES.read_text("utf-8-sig").splitlines()))
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    bge = LocalBGE(MODEL, 512)
    hybrid = LocalHybridRetriever(bge, metadata_boost=MetadataBoostPolicy(enabled=False))
    cross = LocalCrossEncoder(Settings().local_reranker_dir)
    cross.scores("预热", ["预热"])
    groups: dict[str, list[dict]] = {k: [] for k in ["keyword", "dense", "hybrid", "rule", "cross"]}
    with Session(engine) as session:
        index(session, bge, [dict(id="course", title=title, content=parsed.text)])
        chunks = list(session.scalars(select(DocumentChunk.content)))
        anchors = {int(n): paragraphs[int(n)] for c in cases for n in c["paragraphs"].split()}
        if any(not compact(t) or compact(t) not in compact(parsed.text) for t in anchors.values()):
            raise ValueError("缺少参照段落")
        missing = [n for n, t in anchors.items() if not score(chunks, [t])[0]]
        print("chunks", len(chunks), "missing", missing, flush=True)
        # 预热 SQLite 和查询编码，重排一律复用原始混合候选。
        hybrid.retrieve(session, knowledge_base_id="k", workspace_id="w", query="预热", limit=15)
        for case in cases:
            query = case["query"]
            gold = [anchors[int(n)] for n in case["paragraphs"].split()]
            pool = []
            hybrid_ms = 0.0
            for name, rows in groups.items():
                start = perf_counter()
                if name == "keyword":
                    hits = hybrid.keyword_retriever.retrieve(
                        session, knowledge_base_id="k", workspace_id="w", query=query, limit=15
                    )
                elif name == "dense":
                    hits = hybrid._semantic_retrieve(
                        session,
                        knowledge_base_id="k",
                        workspace_id="w",
                        query=query,
                        limit=15,
                        embedding_revision=1,
                    )
                elif name == "hybrid":
                    pool = hits = hybrid.retrieve(
                        session, knowledge_base_id="k", workspace_id="w", query=query, limit=15
                    )
                else:
                    ranker = cross if name == "cross" else RuleReranker()
                    hits = ranker.rerank(query=query, candidates=pool, limit=15)
                elapsed = (perf_counter() - start) * 1000
                if name == "hybrid":
                    hybrid_ms = elapsed
                if name in ("rule", "cross"):
                    elapsed += hybrid_ms
                    if sorted(h.locator for h in hits) != sorted(h.locator for h in pool):
                        raise ValueError("重排改变候选集合")
                gate = RetrievalAnswerabilityGate.decide(
                    query=query, evidences=hits[:5], enabled=True, query_profile="local"
                )
                rows.append(
                    dict(
                        id=case["id"],
                        ranks=score([h.content for h in hits], gold),
                        order=[int(h.locator.split(":")[-1]) for h in hits],
                        allow=gate.is_answerable,
                        ms=round(elapsed, 2),
                    )
                )
    return dict(
        source_sha256=SOURCE,
        cases_sha256=hashlib.sha256(CASES.read_bytes().replace(b"\r\n", b"\n")).hexdigest(),
        model=MODEL,
        revision=REVISION,
        reranker=HASHES,
        chunker=StructuredChunker.version,
        chunks=len(chunks),
        characters=sum(map(len, chunks)),
        longest=max(map(len, chunks)),
        missing=missing,
        summary={k: summary(rows) for k, rows in groups.items()},
        results=groups,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = run(args.source)
    args.output.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(report["summary"])
