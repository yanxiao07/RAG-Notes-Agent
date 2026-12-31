"""学习工具的结构化调用共用网关协商、限流、用量和截断检查。"""

import re
from typing import TypeVar

from pydantic import BaseModel

from app.core.chat_gateway import post_chat
from app.core.chat_usage import record_response
from app.core.config import Settings
from app.core.model_resilience import model_call_slot

T = TypeVar("T", bound=BaseModel)


def structured(
    settings: Settings,
    messages: list[dict[str, str]],
    schema: type[T],
    *,
    max_tokens: int = 3072,
    timeout: int = 40,
    effort: str = "auto",
) -> T:
    with model_call_slot(settings, operation="chat_completion"):
        response = post_chat(
            settings.llm_base_url.rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {settings.llm_api_key}"},
            json=dict(
                model=settings.llm_model,
                max_tokens=max_tokens,
                stream=False,
                response_format={"type": "json_object"},
                messages=messages,
                **({"reasoning_effort": effort} if effort != "auto" else {}),
            ),
            timeout=min(timeout, settings.llm_timeout_seconds),
        )
    response.raise_for_status()
    data = response.json()
    record_response(data)
    choice = data["choices"][0]
    if choice.get("finish_reason") == "length":
        raise ValueError()
    content = choice["message"]["content"].strip()
    if content.startswith("```") and content.endswith("```"):
        content = re.sub(r"^(?:json)?\s*", "", content[3:-3], flags=re.I)
    return schema.model_validate_json(content)
