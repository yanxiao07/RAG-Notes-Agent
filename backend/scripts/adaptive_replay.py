"""受控查询扩展回放：固定改写文本，真实 BGE，隔离 SQLite，不访问外部模型。"""

import json
from unittest.mock import patch

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.application.retrieval_service import RetrievalService
from app.core.config import Settings
from app.core.database import Base
from app.domain.knowledge.models import DocumentChunk
from app.rag.local_bge import MODEL, LocalBGE
from app.rag.query_rewrite import OpenAICompatibleQueryRewriter
from scripts.course_baseline import ROOT, index

DOCS = {
    "过拟合": "训练误差低，验证误差反而增大，称为过拟合。正则化可以改善泛化能力。",
    "欠拟合": "欠拟合的模型在训练集和验证集上的表现都较差。",
    "梯度消失": "深层网络的反向传播中梯度逐层衰减，靠近输入层的参数几乎无法更新。",
    "学习率": "步长过大会导致损失函数振荡，难以收敛。",
    "实验要求": "实验报告提交截止日期为六月十日。",
    "考核办法": "期末考试占总成绩百分之六十。",
}
CASES = [
    ("实验报告截止日期是哪天？", "direct", "", "实验要求"),
    ("期末考试占比是多少？", "direct", "", "考核办法"),
    (
        "为什么神经网络训练到第20轮后验证集损失反而增大？",
        "step_back",
        "过拟合如何影响验证误差？",
        "过拟合",
    ),
    ("为何步子迈得太大反而学不好？", "step_back", "学习率如何影响梯度下降的收敛？", "学习率"),
    (
        "模型训练集上表现很好，换一批数据就很差，怎么回事？",
        "hyde",
        "模型过拟合时训练误差低而泛化误差大。",
        "过拟合",
    ),
    (
        "网络很深，前几层几乎学不到东西，怎么回事？",
        "hyde",
        "反向传播中梯度逐层衰减可能造成梯度消失。",
        "梯度消失",
    ),
]


def main() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    config = Settings(
        database_url="sqlite:///:memory:",
        cache_enabled=False,
        embedding_provider="local_bge",
        embedding_model=MODEL,
        embedding_dimensions=512,
        reranker_enabled=False,
        llm_api_key="fixture",
        llm_model="fixture",
        query_rewrite_multi_query_enabled=True,
    )
    rows = []
    with Session(engine) as session:
        index(
            session,
            LocalBGE(MODEL, 512),
            [dict(id=str(i), title=t, content=c) for i, (t, c) in enumerate(DOCS.items())],
        )
        stored = {c.id: c.content for c in session.scalars(select(DocumentChunk))}
        for query, strategy, expansion, target in CASES:
            row: dict[str, object] = dict(
                query=query, strategy=strategy, fixture=expansion, target=target
            )
            for enabled in (False, True):
                service = RetrievalService()
                with patch.object(
                    OpenAICompatibleQueryRewriter, "rewrite", return_value=expansion
                ) as call:
                    hits = service.search(
                        session,
                        knowledge_base_id="k",
                        workspace_id="w",
                        query=query,
                        limit=3,
                        settings_override=config.model_copy(
                            update={"query_rewrite_enabled": enabled}
                        ),
                    )
                assert call.call_count == int(enabled and bool(expansion))
                assert service.query_plan.strategy == (strategy if enabled else "disabled")
                assert not service.query_rewrite_fallback
                assert all(h.title in DOCS and h.content == stored[h.source_id] for h in hits)
                row["adaptive" if enabled else "baseline"] = [h.title for h in hits]
            rows.append(row)
    print([(r["target"], r["baseline"], r["adaptive"]) for r in rows])
    (ROOT / "adaptive-replay.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=2) + "\n", "utf8"
    )


if __name__ == "__main__":
    main()
