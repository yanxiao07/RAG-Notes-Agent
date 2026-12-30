"""可选的离线语义模型测试，使用已下载的固定权重。"""

import math
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import ModelUnavailableError
from app.rag.embeddings import build_embedding_provider, cosine_similarity
from app.rag.local_bge import MODEL, ROOT


def test_local_model_never_silently_uses_hashing() -> None:
    with pytest.raises(ModelUnavailableError, match="512"):
        build_embedding_provider(Settings(embedding_provider="local_bge", embedding_dimensions=256))


def test_local_bge_real_inference() -> None:
    pytest.importorskip("onnxruntime")
    pytest.importorskip("tokenizers")
    if not (Path.home() / ".cache/rag-notes/bge-small-zh-v1.5/model_quantized.onnx").exists():
        pytest.skip("未安装可选模型")
    provider = build_embedding_provider(
        Settings(
            embedding_provider="local_bge",
            embedding_dimensions=512,
            embedding_model="bge-small-zh-v1.5",
        )
    )
    assert provider.embed_documents([]) == []
    q = provider.embed_query("如何请假？")
    a, b = provider.embed_documents(["员工休假须提交申请。", "交换机故障排查方法。"])
    assert len(q) == len(a) == len(b) == 512
    assert math.isclose(math.hypot(*q), 1.0, abs_tol=1e-5)
    assert cosine_similarity(q, a) > cosine_similarity(q, b)


def test_local_bge_configuration_and_retrieval(client: TestClient) -> None:
    pytest.importorskip("onnxruntime")
    pytest.importorskip("tokenizers")
    if not (ROOT / "model_quantized.onnx").exists():
        pytest.skip("未安装可选模型")
    url = "/api/v1/runtime/model-configuration"
    probe = client.post(
        url + "/test/embedding", json={"provider": "local_bge", "model": MODEL, "baseUrl": ""}
    )
    assert probe.status_code == 200
    assert "512" in probe.json()["message"]
    patch = {"embeddingProvider": "local_bge", "embeddingModel": MODEL, "embeddingDimensions": 256}
    assert client.put(url, json=patch).status_code == 422
    patch["embeddingDimensions"] = 512
    assert client.put(url, json=patch).status_code == 200
    status = client.get("/api/v1/runtime/configuration").json()
    assert status["embedding"]["configured"]
    kb = client.post("/api/v1/knowledge-bases", json={"name": "测试课程"}).json()["id"]
    response = client.post(
        f"/api/v1/knowledge-bases/{kb}/notes", json={"title": "课程", "content": "实验报告周五提交"}
    )
    assert response.is_success
    search = client.post(
        "/api/v1/retrieval/search",
        json={"knowledgeBaseId": kb, "query": "实验报告何时提交？", "limit": 4},
    )
    assert search.is_success
    assert "周五" in search.text
