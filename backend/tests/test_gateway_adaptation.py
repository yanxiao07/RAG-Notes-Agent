from contextlib import contextmanager

import httpx

from app.agent.llm import OpenAICompatibleLLM, supported_efforts
from app.core.config import Settings


def config(model):
    return Settings(
        llm_model=model,
        llm_provider="openai_compatible",
        llm_base_url="https://example.invalid/v1",
        llm_api_key="testing-only",
    )


def test_family_and_metadata(monkeypatch):
    assert supported_efforts(config("openai/gpt-5-mini")) == ["low", "high"]
    assert not supported_efforts(config("gpt-4o"))
    from app.core.chat_gateway import discover

    settings = config("course-alias")

    def metadata(url, **kw):
        assert url.endswith("/models")
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "other", "supported_parameters": []},
                    {
                        "id": "course-alias",
                        "supported_parameters": ["reasoning_effort", "temperature"],
                    },
                ]
            },
        )

    monkeypatch.setattr(httpx, "get", metadata)
    discover(settings)
    assert supported_efforts(settings) == ["low", "high"]
    assert not supported_efforts(settings.model_copy(update={"llm_api_key": "other"}))


def test_stream_adapts_once_and_accepts_plain_json(monkeypatch):
    settings = config("vendor/qwen4-max")
    requests = []

    @contextmanager
    def stream(self, method, url, **kw):
        payload = kw["json"]
        requests.append(dict(payload))
        request = httpx.Request(method, url)
        for field in ("reasoning_effort", "stream_options", "stream"):
            if payload.get(field):
                yield httpx.Response(
                    400,
                    request=request,
                    json={"error": {"message": f"Unsupported parameter: {field}"}},
                )
                return
        yield httpx.Response(
            200,
            request=request,
            json={
                "choices": [{"message": {"content": "完成"}}],
                "usage": {"prompt_tokens": 11, "completion_tokens": 2},
            },
        )

    monkeypatch.setattr(httpx.Client, "stream", stream)
    for count in (4, 5):
        model = OpenAICompatibleLLM(settings)
        model.effort = "high"
        assert list(model.stream_answer(conversation=[], evidence=[], response_mode="direct")) == [
            "完成"
        ]
        assert model.usage and len(requests) == count
        assert not supported_efforts(settings)
        assert model.effort == "auto"


def test_non_stream_adaptation_and_no_credentials_retry(monkeypatch):
    from app.core.chat_gateway import post_chat

    calls = []

    def post(url, **kw):
        payload = kw["json"]
        calls.append(dict(payload))
        if payload["model"] == "auth":
            return httpx.Response(401, text="unsupported temperature")
        for key in ("temperature", "max_tokens", "response_format"):
            if key in payload:
                return httpx.Response(422, text=f"{key} is not supported")
        return httpx.Response(200)

    monkeypatch.setattr(httpx, "post", post)

    def send(model):
        return post_chat(
            "https://example.invalid/v1/chat/completions",
            headers={},
            timeout=2,
            json={
                "model": model,
                "max_tokens": 99,
                "temperature": 0,
                "response_format": {"type": "json_object"},
            },
        )

    assert send("custom").status_code == 200
    assert calls[-1] == {"model": "custom", "max_completion_tokens": 99}
    assert send("custom").status_code == 200 and len(calls) == 5
    assert send("auth").status_code == 401 and len(calls) == 6


def test_modern_gateway_does_not_receive_legacy_fields(monkeypatch):
    from app.core.chat_gateway import post_chat

    def validate(url, **kw):
        assert kw["json"] == {"max_completion_tokens": 101, "model": "gpt-5-mini"}
        return httpx.Response(200)

    monkeypatch.setattr(httpx, "post", validate)
    post_chat(
        "https://example.invalid/v1/chat/completions",
        headers={},
        timeout=2,
        json={"model": "gpt-5-mini", "max_tokens": 101, "temperature": 0.2},
    )


def test_failure_never_replays_after_partial_answer(monkeypatch):
    import pytest

    from app.core.errors import ModelUnavailableError

    calls = []

    @contextmanager
    def stream(self, method, url, **kw):
        calls.append(1)
        yield httpx.Response(
            200,
            request=httpx.Request(method, url),
            text='data: {"choices":[{"delta":{"content":"part"}}]}\n\n'
            'data: {"choices":[{"finish_reason":"length"}]}\n\n',
        )

    monkeypatch.setattr(httpx.Client, "stream", stream)
    answer = OpenAICompatibleLLM(config("any-model")).stream_answer(
        conversation=[], evidence=[], response_mode="direct"
    )
    assert next(answer) == "part"
    with pytest.raises(ModelUnavailableError):
        next(answer)
    assert len(calls) == 1
