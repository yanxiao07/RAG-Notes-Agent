import httpx

from app.application.configuration_service import ConfigurationService


def test_chat_usage_and_identity(client, monkeypatch):
    original = ConfigurationService.resolve_settings

    def settings(*args, **kw):
        return original(*args, **kw).model_copy(
            update={
                "llm_provider": "openai_compatible",
                "llm_model": "course-test",
                "llm_api_key": "mock",
            }
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", settings)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "用量"}).json()["id"]
    cid = client.post(
        "/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "课堂"}
    ).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    calls = []
    from contextlib import contextmanager

    @contextmanager
    def stream(self, method, url, **kwargs):
        calls.append(kwargs["json"])
        yield httpx.Response(
            200,
            request=httpx.Request("POST", url),
            text='data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'
            'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n\n'
            "data: [DONE]\n",
        )

    monkeypatch.setattr(httpx.Client, "stream", stream)
    client.post(path, json={"content": "你是什么模型？"})
    assert not calls
    client.post(path, json={"content": "解释 LR 分析", "chatMode": True})
    rows = client.get(path).json()["items"]
    assert "course-test" in rows[1]["content"]
    assert rows[1]["usage"]["totalTokens"] == 0
    assert rows[-1]["usage"]["totalTokens"] == 14 and rows[-1]["usage"]["calls"] == 1
    assert calls[0]["stream_options"]["include_usage"]
    assert not rows[-1]["citations"]
    client.post(path, json={"content": "不要带历史", "chatMode": True, "contextTurns": 0})
    assert [m["content"] for m in calls[-1]["messages"] if m["role"] == "user"] == ["不要带历史"]


def test_live_synthetic_chat(client, monkeypatch):
    import json
    import os

    import pytest

    if os.environ.get("RAG_PHASE6_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    from app.core.config import get_settings
    from app.core.database import SessionLocal, set_workspace_scope
    from scripts.course_baseline import ROOT

    wid = get_settings().default_workspace_id
    with SessionLocal() as session:
        set_workspace_scope(session, wid)
        config = ConfigurationService().resolve_settings(session, workspace_id=wid)
    assert config.llm_provider == "openai_compatible"
    original = ConfigurationService.resolve_settings

    def synthetic(self, *args, **kwargs):
        return original(self, *args, **kwargs).model_copy(
            update={
                key: getattr(config, key)
                for key in ("llm_model", "llm_provider", "llm_base_url", "llm_api_key")
            }
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", synthetic)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "课堂演示"}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "DFA"}).json()[
        "id"
    ]
    path = f"/api/v1/conversations/{cid}/messages"
    records = []
    for query in [
        "本题编号为 PX47。请用表格和状态图演示 DFA 的转移 I0 经 S 到 I1，经 T 到 I2，"
        "经 a 到 I3，I1 经分号到 I4，I4 经 T 到 I5，经 a 到 I3。仅输出表格和图。",
        "上一题的编号是什么？仅输出编号。",
    ]:
        response = client.post(path, json={"content": query, "chatMode": True, "contextTurns": 3})
        assert "event: completed" in response.text
        message = client.get(path).json()["items"][-1]
        assert message["usage"]["totalTokens"] > 0
        records.append(
            {
                "query": query,
                "content": message["content"],
                "usage": message["usage"],
                "model": message["modelName"],
            }
        )
    (ROOT / "live-dialogue.json").write_text(
        json.dumps(records, ensure_ascii=False, indent=2) + "\n", "utf8"
    )
    assert "graph-json" in records[0]["content"]
    assert "PX47" in records[1]["content"]
