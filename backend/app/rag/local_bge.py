"""只使用固定版本的本地 ONNX 权重，不在服务请求中联网下载。"""

import hashlib
import math
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.core.errors import ModelUnavailableError

MODEL = "bge-small-zh-v1.5"
ROOT = Path.home() / ".cache" / "rag-notes" / MODEL
REVISION = "75c43b069aac4d136ba6bc1122f995fedcfd2781"
FILES = {
    "onnx/model_quantized.onnx": "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
    "tokenizer.json": "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
}


def verified_file(name: str) -> bytes:
    data = (ROOT / Path(name).name).read_bytes()
    if hashlib.sha256(data).hexdigest() != FILES[name]:
        raise ValueError("模型文件校验失败")
    return data


@lru_cache(maxsize=1)
def _runtime() -> tuple[Any, Any]:
    from importlib import import_module

    ort = import_module("onnxruntime")
    tokenizer = import_module("tokenizers").Tokenizer.from_str(
        verified_file("tokenizer.json").decode()
    )
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(
        verified_file("onnx/model_quantized.onnx"),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    return tokenizer, session


class LocalBGE:
    name = "local_bge"
    model_name = MODEL
    dimensions = 512

    def __init__(self, model: str, dimensions: int) -> None:
        if model != MODEL or dimensions != self.dimensions:
            raise ModelUnavailableError(message=f"本地模型必须配置为 {MODEL}，维度 512。")
        try:
            self.tokenizer, self.session = _runtime()
        except Exception as exc:
            raise ModelUnavailableError(
                message="本地 BGE 加载失败，请检查依赖和文件校验值。"
            ) from exc

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents(["为这个句子生成表示以用于检索相关文章：" + text])[0]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        try:
            for start in range(0, len(texts), 8):
                batch = self.tokenizer.encode_batch(texts[start : start + 8])
                hidden = self.session.run(
                    ["last_hidden_state"],
                    {
                        "input_ids": [x.ids for x in batch],
                        "attention_mask": [x.attention_mask for x in batch],
                        "token_type_ids": [x.type_ids for x in batch],
                    },
                )[0]
                for row in hidden[:, 0, :].tolist():
                    norm = math.hypot(*row)
                    if len(row) != self.dimensions or not norm or not math.isfinite(norm):
                        raise ValueError
                    vectors.append([x / norm for x in row])
            if len(vectors) != len(texts):
                raise ValueError
        except Exception as exc:
            raise ModelUnavailableError(message="本地 BGE 推理失败。") from exc
        return vectors
