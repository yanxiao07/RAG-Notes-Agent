"""OpenAI 兼容网关参数协商。缓存只保留能力和配置摘要，不保存密钥或对话。"""

import hashlib
import re
from dataclasses import dataclass, field
from threading import Lock
from time import monotonic
from typing import Any

import httpx

from app.core.config import Settings

MAX_ADJUSTMENTS = 5


@dataclass
class Profile:
    expires: float = field(default_factory=lambda: monotonic() + 900)
    metadata_checked: bool = False
    parameters: frozenset[str] | None = None
    rejected: frozenset[str] = frozenset()


_lock = Lock()
_profiles: dict[bytes, Profile] = {}


def profile(url: str, model: str, headers: dict[str, str]) -> Profile:
    key = hashlib.sha256(
        "\0".join((url, model, headers.get("Authorization", ""))).encode()
    ).digest()
    with _lock:
        entry = _profiles.get(key)
        if entry is None or entry.expires <= monotonic():
            if len(_profiles) >= 256:
                _profiles.pop(next(iter(_profiles)))
            entry = _profiles[key] = Profile()
        return entry


def _current(settings: Settings) -> Profile:
    return profile(
        settings.llm_base_url.rstrip("/") + "/chat/completions",
        settings.llm_model,
        {"Authorization": f"Bearer {settings.llm_api_key}"},
    )


def _openai_reasoner(model: str) -> bool:
    return bool(re.match(r"^(gpt-5|o[134])(?:[.\-]|$)", model.lower().split("/")[-1]))


def discover(settings: Settings) -> None:
    """只在查询助手选项时尝试非计费的模型目录，不探测对话、不跟随重定向。"""
    if settings.llm_provider != "openai_compatible" or not settings.llm_api_key:
        return
    entry = _current(settings)
    with _lock:
        if entry.metadata_checked:
            return
        entry.metadata_checked = True
    try:
        res = httpx.get(
            settings.llm_base_url.rstrip("/") + "/models",
            headers={"Authorization": f"Bearer {settings.llm_api_key}"},
            timeout=2.0,
            follow_redirects=False,
        )
        if res.status_code != 200:
            return
        for item in res.json()["data"]:
            if isinstance(item, dict) and item.get("id") == settings.llm_model:
                params = item.get("supported_parameters")
                if isinstance(params, list) and all(isinstance(p, str) for p in params):
                    entry.parameters = frozenset(params)
                return
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return


def supported_efforts(settings: Settings) -> list[str]:
    if settings.llm_provider != "openai_compatible":
        return []
    entry = _current(settings)
    if "reasoning_effort" in entry.rejected:
        return []
    model = settings.llm_model.lower().split("/")[-1]
    # 只展示已知可用的两档。通用 reasoning 标记未必支持 reasoning_effort。
    if entry.parameters is not None:
        enabled = "reasoning_effort" in entry.parameters
    else:
        enabled = (
            _openai_reasoner(model)
            and not re.search(r"chat|pro|o1-mini|o1-preview", model)
            or bool(re.match(r"^(qwen4-max|deepseek-v4-(flash|pro))(?:-|$)", model))
        )
    return ["low", "high"] if enabled else []


def adapt(data: dict[str, Any], entry: Profile) -> dict[str, Any]:
    request = data.copy()
    params = entry.parameters
    for key in ("temperature", "response_format", "reasoning_effort", "stream_options"):
        if key in entry.rejected or (
            params is not None and key != "stream_options" and key not in params
        ):
            request.pop(key, None)
    modern = _openai_reasoner(data["model"])
    if modern:
        request.pop("temperature", None)
    if params is not None and ("max_completion_tokens" in params or "max_tokens" in params):
        modern = "max_completion_tokens" in params
    if "max_tokens" in entry.rejected:
        modern = True
    if "max_completion_tokens" in entry.rejected:
        modern = False
    if modern and "max_tokens" in request:
        request["max_completion_tokens"] = request.pop("max_tokens")
    if "stream" in entry.rejected:
        request.pop("stream_options", None)
        request.pop("stream", None)
    return request


def negotiate(response: httpx.Response, request: dict[str, Any], entry: Profile) -> bool:
    if response.status_code not in (400, 422):
        return False
    error = response.read()[:4096].decode(errors="replace").lower()
    if not re.search(
        r"not support|unsupported|not allowed|unknown|unrecognized|extra_forbidden|"
        r"not permitted|only .*supported|不支持|不允许|unexpected|invalid parameter",
        error,
    ):
        return False
    # 只修正被明确点名的字段。始终保留生成上限，不在两个上限字段之间循环。
    for key in (
        "stream_options",
        "reasoning_effort",
        "temperature",
        "response_format",
        "max_tokens",
        "max_completion_tokens",
        "stream",
    ):
        if key not in request or not re.search(r"\b" + key + r"\b", error):
            continue
        with _lock:
            if key.startswith("max_") and entry.rejected & {"max_tokens", "max_completion_tokens"}:
                return False
            entry.rejected = entry.rejected | {key}
        return True
    return False


def post_chat(
    url: str, *, headers: dict[str, str], json: dict[str, Any], timeout: float
) -> httpx.Response:
    entry = profile(url, json["model"], headers)
    request = adapt(json, entry)
    for _ in range(MAX_ADJUSTMENTS):
        response = httpx.post(url, headers=headers, json=request, timeout=timeout)
        if not negotiate(response, request, entry):
            return response
        request = adapt(json, entry)
    return httpx.post(url, headers=headers, json=request, timeout=timeout)
