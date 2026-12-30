"""Embedding Provider 的分批请求回归测试。"""

from types import SimpleNamespace
from typing import cast

import httpx
import pytest
from sqlalchemy.orm import Session

from app.application.embedding_service import EmbeddingService
from app.core.config import Settings
from app.core.errors import ConfigurationError, ModelUnavailableError
from app.rag.embeddings import HashingEmbeddingProvider, OpenAICompatibleEmbeddingProvider
from app.rag.retrieval import LocalHybridRetriever


def test_openai_compatible_embedding_batches_large_document_requests(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[list[str]] = []

    def fake_post(_: str, *, json: dict[str, object], **__: object) -> httpx.Response:
        inputs = cast(list[str], json["input"])
        calls.append(inputs)
        return httpx.Response(
            200,
            request=httpx.Request("POST", "https://models.example.com/v1/embeddings"),
            json={"data": [{"embedding": [1.0, 0.0]} for _ in inputs]},
        )

    monkeypatch.setattr("app.rag.embeddings.httpx.post", fake_post)
    provider = OpenAICompatibleEmbeddingProvider(
        Settings(
            embedding_api_key="test-key",
            embedding_model="test-embedding",
            embedding_base_url="https://models.example.com/v1",
            embedding_batch_size=25,
        )
    )

    vectors = provider.embed_documents([f"chunk-{index}" for index in range(26)])

    assert [len(batch) for batch in calls] == [25, 1]
    assert len(vectors) == 26
    assert vectors[0] == [1.0, 0.0]


def test_embedding_service_rejects_dimension_mismatch_before_database_write() -> None:
    service = EmbeddingService(expected_dimensions=1536)

    with pytest.raises(ConfigurationError) as error:
        service._validate_vector_dimensions([[0.0] * 256])

    assert error.value.details == {"expectedDimensions": 1536, "actualDimensions": 256}


def test_embedding_response_order_and_validation(monkeypatch: pytest.MonkeyPatch) -> None:
    rows = [{"index": 1, "embedding": [0, 1]}, {"index": 0, "embedding": [1, 0]}]
    monkeypatch.setattr(
        "app.rag.embeddings._post_and_raise",
        lambda *a, **kw: httpx.Response(200, json={"data": rows}),
    )
    provider = OpenAICompatibleEmbeddingProvider(
        Settings(embedding_api_key="fake", embedding_model="test")
    )
    assert provider.embed_documents(["甲", "乙"]) == [[1, 0], [0, 1]]
    for bad in [
        {"index": 0, "embedding": [0, 1]},
        {"embedding": [0, 1]},
        {"index": 1, "embedding": ["nan", 1]},
        {"index": 1, "embedding": [0, 0]},
    ]:
        rows[0] = bad
        with pytest.raises(ModelUnavailableError):
            provider.embed_documents(["甲", "乙"])


def test_same_dimension_foreign_model_is_excluded(monkeypatch: pytest.MonkeyPatch) -> None:
    provider = HashingEmbeddingProvider(8)
    retriever = LocalHybridRetriever(provider)
    row = SimpleNamespace(
        provider_name=provider.name,
        model_name=provider.model_name,
        dimensions=8,
        embedding=provider.embed_query("测试"),
    )
    note = SimpleNamespace(id="n", title="标题", content="测试")
    monkeypatch.setattr(
        retriever.embedding_repository, "list_by_knowledge_base", lambda *a, **k: []
    )
    monkeypatch.setattr(
        retriever.note_embedding_repository, "list_by_knowledge_base", lambda *a, **k: [(row, note)]
    )
    with Session() as session:

        def count() -> int:
            return len(
                retriever._semantic_retrieve(
                    session,
                    workspace_id="w",
                    knowledge_base_id="k",
                    query="测试",
                    limit=1,
                    embedding_revision=1,
                )
            )

        assert count() == 1
        row.model_name = "other"
        assert count() == 0
        row.model_name = provider.model_name
        row.provider_name = "other"
        assert count() == 0
