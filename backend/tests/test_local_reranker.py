from app.core.config import Settings
from app.rag.cache import InMemoryCache
from app.rag.rerank import build_reranker
from app.rag.retrieval import Evidence


def test_missing_local_model_does_not_poison_cache(tmp_path):
    settings = Settings(
        reranker_provider="local_cross_encoder",
        reranker_model="bge-reranker-base",
        local_reranker_dir=str(tmp_path),
    )
    ranker = build_reranker(settings, cache=InMemoryCache(max_entries=10))
    assert ranker.name == "local_cross_encoder"
    candidates = [
        Evidence("note", str(i), "课程", text, 0.2, str(i))
        for i, text in enumerate(["期末考试时间为六月十日。", "实验报告提交时间为六月十二日。"])
    ]
    for _ in range(2):
        result = ranker.rerank(query="实验报告提交时间", candidates=candidates, limit=1)
        assert result[0].source_id == "1"
        assert ranker.used_fallback and not ranker.cache_hit


def test_local_ranker_cache_limit_and_order(monkeypatch):
    from app.rag.local_reranker import LocalCrossEncoder

    calls = []

    def scores(self, query, texts):
        calls.append(query)
        return [0.1, 0.9]

    monkeypatch.setattr(LocalCrossEncoder, "scores", scores)
    ranker = build_reranker(
        Settings(reranker_provider="local_cross_encoder", reranker_model="bge-reranker-base"),
        cache=InMemoryCache(max_entries=10),
    )
    candidates = [
        Evidence("note", str(i), "课程", text, 0.2, str(i))
        for i, text in enumerate(["期末考试时间为六月十日。", "实验报告提交时间为六月十二日。"])
    ]
    for limit in [1, 1, 2]:
        hits = ranker.rerank(query="报告时间", candidates=candidates, limit=limit)
        assert [x.source_id for x in hits] == ["1", "0"][:limit]
        assert not ranker.used_fallback
    assert len(calls) == 2
    assert candidates[1].score == 0.2
