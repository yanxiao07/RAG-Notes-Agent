"""可选的离线语义模型测试，使用已下载的固定权重。"""

import math
from pathlib import Path

import pytest

from app.core.config import Settings
from app.core.errors import ModelUnavailableError
from app.rag.embeddings import build_embedding_provider, cosine_similarity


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
