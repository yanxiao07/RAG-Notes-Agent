"""按请求汇总聊天网关返回的用量，不把估算值当成账单。"""

from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class Usage:
    calls: int = 0
    reported: int = 0
    prompt: int = 0
    completion: int = 0

    def record(self, value: object) -> None:
        self.calls += 1
        if not isinstance(value, dict):
            return
        a, b = value.get("prompt_tokens"), value.get("completion_tokens")
        if type(a) is int and type(b) is int and min(a, b) >= 0:
            self.reported += 1
            self.prompt += a
            self.completion += b

    def result(self) -> dict[str, int]:
        return dict(
            calls=self.calls,
            reported=self.reported,
            inputTokens=self.prompt,
            outputTokens=self.completion,
            totalTokens=self.prompt + self.completion,
        )


current_usage: ContextVar[Usage | None] = ContextVar("current_usage", default=None)


def record_response(payload: dict) -> None:
    usage = current_usage.get()
    if usage is not None:
        usage.record(payload.get("usage") if isinstance(payload, dict) else None)
