"""本地 BGE 交叉编码器。只接受服务端指定的已校验权重。"""

import hashlib
import math
from dataclasses import replace
from functools import lru_cache
from importlib import import_module
from pathlib import Path
from threading import Lock
from typing import Any

from app.rag.retrieval import Evidence

_LOCK = Lock()
HASHES = {
    "onnx/model.onnx": "15b9a8c3da82eddf263df571281166e00e9308fe19d077084b642ebfcaf06d2b",
    "tokenizer.json": "9eb652ac4e40cc093272bbbe0f55d521cf67570060227109b5cdc20945a4489e",
}


@lru_cache(maxsize=1)
def _load(directory: str) -> tuple[Any, Any]:
    root = Path(directory)
    for name, digest in HASHES.items():
        with (root / name).open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError("unexpected model checksum")
    tokenizer = import_module("tokenizers").Tokenizer.from_file(str(root / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
    ort = import_module("onnxruntime")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(
        str(root / "onnx/model.onnx"), sess_options=options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


class LocalCrossEncoder:
    name = "local_cross_encoder"

    def __init__(self, directory: str):
        self.directory = directory

    def scores(self, query: str, texts: list[str]) -> list[float]:
        values: list[float] = []
        try:
            with _LOCK:
                tokenizer, session = _load(self.directory)
                for start in range(0, len(texts), 4):
                    batch = tokenizer.encode_batch(
                        [(query, text) for text in texts[start : start + 4]]
                    )
                    logits = session.run(
                        None,
                        {
                            "input_ids": [x.ids for x in batch],
                            "attention_mask": [x.attention_mask for x in batch],
                        },
                    )[0]
                    for logit in logits.reshape(-1).tolist():
                        if not math.isfinite(logit):
                            raise ValueError("nonfinite score")
                        values.append(1 / (1 + math.exp(-max(-80, logit))))
        except Exception as exc:
            raise ValueError("local reranker unavailable") from exc
        if len(values) != len(texts):
            raise ValueError("invalid score count")
        return values

    def rerank(self, *, query: str, candidates: list[Evidence], limit: int) -> list[Evidence]:
        if not candidates or limit <= 0:
            return []
        scores = self.scores(query, [item.title + "\n" + item.content for item in candidates])
        ranked = [
            replace(item, score=score) for item, score in zip(candidates, scores, strict=True)
        ]
        return sorted(ranked, key=lambda item: -item.score)[:limit]
