import json
from contextlib import contextmanager

import httpx
import pytest

from app.application.configuration_service import ConfigurationService


@pytest.fixture()
def dialog(client, monkeypatch):
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: httpx.Response(404))
    resolve = ConfigurationService.resolve_settings

    def config(*a, **kw):
        return resolve(*a, **kw).model_copy(
            update=dict(llm_provider="openai_compatible", llm_model="qwen4-max", llm_api_key="test")
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", config)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "化学"}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb}).json()["id"]
    url = f"/api/v1/conversations/{cid}/messages"
    calls = []
    chunks = [{"delta": {"content": "回答"}, "finish_reason": "stop"}]

    @contextmanager
    def stream(self, method, url, **kw):
        calls.append(kw["json"])
        lines = [{"choices": [c]} for c in chunks] + [
            {"choices": [], "usage": {"prompt_tokens": 5, "completion_tokens": 7}}
        ]
        yield httpx.Response(
            200,
            request=httpx.Request("POST", url),
            text="".join("data: " + json.dumps(item) + "\n\n" for item in lines)
            + "data: [DONE]\n\n",
        )

    monkeypatch.setattr(httpx.Client, "stream", stream)

    def ask(text, mode="auto", **kw):
        r = client.post(url, json={"sourceMode": mode, "content": text, **kw})
        assert r.status_code == 200
        return client.get(url).json()["items"][-1]

    return ask, calls, chunks


def test_auto_and_manual_sources(dialog, client):
    ask, calls, _ = dialog
    assert "low" in client.get("/api/v1/assistant-options").json()["efforts"]
    row = ask("用图表展示成绩 65、72、68，再出两道题", reasoningEffort="low")
    assert row["chatMode"] and row["answerSource"] == "model"
    assert calls[-1]["max_tokens"] >= 4096 and calls[-1]["reasoning_effort"] == "low"
    assert ask("根据讲义画出流程图")["answerSource"] == "library"
    assert ask("随便聊聊", "library")["answerSource"] == "library"
    assert len(calls) == 1
    assert ask("/复习计划 7 20")["answerSource"] == "tool"
    assert ask("根据资料解释", "off", reasoningEffort="high")["answerSource"] == "model"
    assert calls[-1]["reasoning_effort"] == "high"


def test_truncated_stream_does_not_publish_reasoning_or_partial_json(dialog):
    ask, calls, chunks = dialog
    chunks[:] = [{"delta": {"reasoning_content": "PRIVATE"}, "finish_reason": "length"}]
    row = ask("画图", "off")
    assert row["state"] == "failed" and "输出上限" in row["content"]
    assert "PRIVATE" not in str(row)
    assert row["usage"]["totalTokens"] == 12
    chunks[:] = [{"delta": {"content": "半截"}, "finish_reason": "length"}]
    row = ask("重试", "off")
    assert row["state"] == "completed" and row["content"].startswith("半截")
    assert "继续生成" in row["content"]
    assert len(calls) <= 4
    assert row["usage"]["totalTokens"] == 12 * (len(calls) - 1)


def test_outline_continues_in_same_message(dialog, monkeypatch):
    ask, calls, chunks = dialog
    original = httpx.Client.stream

    @contextmanager
    def stream(self, method, url, **kwargs):
        chunks[:] = [
            {
                "delta": {"content": "第二章" if calls else "第一章。"},
                "finish_reason": "stop" if calls else "length",
            }
        ]
        with original(self, method, url, **kwargs) as response:
            yield response

    monkeypatch.setattr(httpx.Client, "stream", stream)
    row = ask("编译原理复习大纲", "off")
    assert row["content"] == "第一章。第二章"
    assert row["usage"]["totalTokens"] == 24
    assert calls[1]["messages"][-2]["content"] == "第一章。"


def test_bounded_plan(dialog, monkeypatch):
    ask, calls, _ = dialog
    steps = [{"tool": "study_activity"}, {"tool": "review_plan", "days": 6, "minutes": 30}]

    def plan(url, **kwargs):
        assert "PRIVATE" not in str(kwargs["json"])
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": json.dumps({"steps": steps})}}],
                "usage": {"prompt_tokens": 13, "completion_tokens": 7},
            },
        )

    monkeypatch.setattr(httpx, "post", plan)
    question = "统计最近一周的提问量，再安排六天复习计划，每天半小时"
    result = ask(question, studyMemory="PRIVATE")
    assert result["planSteps"] == ["study_activity", "review_plan"]
    assert result["usage"]["totalTokens"] == 20
    assert "180 分钟" in result["content"] and result["content"].count("~~~ui-json") == 2
    steps[1] = {"tool": "delete_file"}
    bad = ask(question)
    assert not bad["planSteps"] and "~~~" not in bad["content"]
    assert not calls


def test_auto_keeps_local_identity_and_previous_source(dialog):
    ask, calls, chunks = dialog
    assert ask("你是谁")["answerSource"] == "local"
    assert ask("根据讲义列出评分细则")["answerSource"] == "library"
    assert ask("那具体呢？")["answerSource"] == "library"
    assert not calls
    chunks[:] = [{"delta": {"reasoning_content": "PRIVATE"}, "finish_reason": "stop"}]
    row = ask("绘图", "off")
    assert row["state"] == "failed" and "仅返回推理" in row["content"]
    chunks[:] = [{"delta": {"content": ""}, "finish_reason": "stop"}]
    assert "未返回正文" in ask("绘图", "off")["content"]


def test_replan_missing_activity_and_repair_budget(dialog, monkeypatch):
    ask, _, _ = dialog
    steps = [dict(tool="review_plan", days=2, minutes=60)]

    def plan(url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": json.dumps({"steps": steps})}}]},
        )

    monkeypatch.setattr(httpx, "post", plan)
    question = "统计过去7天提问量，并制定3天复习计划，每天20分钟"
    row = ask(question)
    assert row["planSteps"] == ["study_activity", "review_plan"]
    assert "60 分钟" in row["content"] and "先做摸底" in row["content"]
    assert "重新规划" in row["content"]
    steps[:] = [dict(tool="study_activity")]
    row = ask(question)
    assert "60 分钟" in row["content"] and "回看旧问题" in row["content"]


def test_notebook_replans_partial_draft_and_retrieval(dialog, client, monkeypatch):
    from types import SimpleNamespace

    from app.application.retrieval_service import RetrievalService

    ask, _, chunks = dialog
    base = "/api/v1/conversations/"
    kb = client.get("/api/v1/knowledge-bases").json()["items"][0]["id"]
    cid = client.get("/api/v1/knowledge-bases/" + kb + "/conversations").json()["items"][0]["id"]
    url = base + cid + "/study-note"
    assert client.post(url, json={}).status_code >= 400
    for q in ["第一问", "第二问"]:
        chunks[0]["delta"]["content"] = q + "的结论是水的化学式为 H2O。"
        ask(q, "off")
    prompts = []

    def draft(url, **kwargs):
        prompts.append(kwargs["json"]["messages"][-1]["content"])
        data = {
            "title": "水的组成",
            "points": [
                {"turn": 1, "summary": "水的化学式", "quote": "水的化学式为 H2O。"},
                {"turn": 2, "summary": "错误", "quote": "捏造的数值"},
            ],
        }
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": json.dumps(data)}}],
                "usage": {"prompt_tokens": 4, "completion_tokens": 5},
            },
        )

    monkeypatch.setattr(httpx, "post", draft)
    queries = []

    def search(self, session, **kw):
        assert kw["knowledge_base_id"] == kb
        queries.append(kw["query"])
        return (
            []
            if len(queries) == 1
            else [
                SimpleNamespace(
                    title="教材",
                    locator="p1",
                    content="水的化学式为 H2O。",
                    source_type="document_chunk",
                    source_id="abc",
                )
            ]
        )

    monkeypatch.setattr(RetrievalService, "search", search)
    local = client.post(url, json={"lastOnly": True}).json()
    assert len(local["cards"]) == 1 and not queries and not prompts
    note = client.post(url, json={"useModel": True, "findSources": True}).json()
    assert note["evidenceSnapshot"] == [{"sourceType": "document_chunk", "sourceId": "abc"}]
    assert len(prompts) == 2 and "第一问" not in prompts[1]
    assert len(set(queries)) >= 2 and len(queries) <= 4
    assert "教材" in note["content"] and "捏造" not in str(note)
    assert "第二问" in note["content"] and note["usage"]["totalTokens"] == 18
    assert len(note["cards"]) == 2 and "重新规划" in str(note["trace"])
    assert client.post(url, json={"workspaceId": "other"}).status_code == 422


def test_notebook_chart_preserves_table_and_question():
    from sqlalchemy.orm import Session

    from app.agent.notebook import NoteOptions, notebook
    from app.agent.review_plan import review_plan
    from app.core.config import get_settings
    from app.domain.agent.models import Conversation, ConversationMessage

    messages = [
        ConversationMessage(role="user", state="completed", content="/复习计划 5 30"),
        ConversationMessage(
            role="assistant",
            state="completed",
            content="~~~ui-json\n" + json.dumps(review_plan(5, 30), ensure_ascii=False) + "\n~~~",
        ),
    ]
    with Session() as session:
        result = notebook(session, Conversation(), messages, NoteOptions(), get_settings())
    assert "| 第1天 | 12 | 12 | 6 |" in result["content"]
    assert "150 分钟" in result["title"] and "ui-json" not in result["content"]


def test_tutor_requires_scope_and_verifies_quotes(client, dialog, monkeypatch):
    from types import SimpleNamespace

    from app.application.retrieval_service import RetrievalService

    kb = client.get("/api/v1/knowledge-bases").json()["items"][0]["id"]
    url = f"/api/v1/knowledge-bases/{kb}/tutor"
    args = {"topic": "水", "strategy": "repair", "focus": "单位换算", "useLibrary": True}
    assert client.post(url.replace(kb, "missing"), json=args).status_code == 404
    assert client.post(url, json={**args, "history": "private"}).status_code == 422
    assert client.post(url, json={**args, "strategy": "delete"}).status_code == 422
    searches = []

    def search(self, session, **kw):
        searches.append(kw["knowledge_base_id"])
        return [SimpleNamespace(title="教材", locator="p2", content="水的化学式为 H2O。")]

    monkeypatch.setattr(RetrievalService, "search", search)
    draft = {
        "lesson": "注意元素符号",
        "question": "水的化学式？",
        "options": ["H2O", "CO2"],
        "answer": 0,
        "explanation": "两个氢原子和一个氧原子",
        "quote": "编造的引文来自假的教材",
    }

    def generate(url, **kwargs):
        assert "单位换算" in str(kwargs["json"])
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": json.dumps(draft)}}],
                "usage": {"prompt_tokens": 13, "completion_tokens": 7},
            },
        )

    monkeypatch.setattr(httpx, "post", generate)
    data = client.post(url, json=args).json()
    assert data["source"] is None and "编造" not in str(data)
    draft["quote"] = "水的化学式为 H2O。"
    data = client.post(url, json=args).json()
    assert data["source"]["title"] == "教材" and data["usage"]["totalTokens"] == 20
    assert data["quiz"]["answer"] == 0 and data["quiz"]["type"] == "quiz"
    for invalid in (
        {"lesson": "  "},
        {"options": ["é", "e\u0301"]},
        {"explanation": "TN = 100 - 60 = 50。"},
    ):
        original = draft.copy()
        draft.update(invalid)
        assert client.post(url, json={**args, "useLibrary": False}).status_code >= 400
        draft.update(original)
    draft["answer"] = 3
    assert client.post(url, json={**args, "useLibrary": False}).status_code >= 400
    assert searches == [kb, kb]


def test_history_offset_does_not_repeat_first_page(client):
    kb = client.post("/api/v1/knowledge-bases", json={"name": "分页"}).json()["id"]
    for i in range(3):
        client.post("/api/v1/conversations", json={"knowledgeBaseId": kb, "title": str(i)})
    path = f"/api/v1/knowledge-bases/{kb}/conversations"
    first = client.get(path, params={"limit": 2}).json()
    second = client.get(path, params={"limit": 2, "offset": 2}).json()
    assert first["hasMore"] and not second["hasMore"]
    assert len({x["id"] for x in first["items"] + second["items"]}) == 3
    assert client.get(path, params={"offset": -1}).status_code == 422


def test_outline_empty_first_budget_splits_without_leaking_reasoning(dialog, monkeypatch):
    ask, calls, chunks = dialog
    original = httpx.Client.stream

    @contextmanager
    def stream(self, method, url, **kwargs):
        chunks[:] = (
            [{"delta": {"reasoning_content": "PRIVATE"}, "finish_reason": "length"}]
            if not calls
            else [{"delta": {"content": f"章节{len(calls)}"}, "finish_reason": "stop"}]
        )
        with original(self, method, url, **kwargs) as response:
            yield response

    monkeypatch.setattr(httpx.Client, "stream", stream)
    row = ask("编译原理复习大纲", "off")
    assert row["content"] == "章节1\n\n章节2"
    assert row["usage"]["totalTokens"] == 36
    assert "PRIVATE" not in str(calls)


def test_long_review_writes_in_sections_before_hitting_limit(dialog):
    ask, calls, chunks = dialog
    chunks[:] = [{"delta": {"content": "## 章节\n概念"}, "finish_reason": "stop"}]
    row = ask("写一份编译原理期末复习大纲", "off")
    assert row["content"].count("## 章节") == 3
    assert row["usage"]["totalTokens"] == 36
    assert "第 2/3 部分" in calls[1]["messages"][-1]["content"]
    assert "第 3/3 部分" in calls[2]["messages"][-1]["content"]


def test_brief_outline_stays_single_call(dialog):
    ask, calls, _ = dialog
    ask("用一句话概括期末复习大纲", "off")
    assert len(calls) == 1


def test_outline_stops_when_model_already_finished(dialog):
    ask, calls, chunks = dialog
    text = "## 第一部分 词法\n内容\n## 第二部分 语法\n内容\n## 第三部分 语义\n内容"
    chunks[:] = [{"delta": {"content": text}, "finish_reason": "stop"}]
    row = ask("编译原理期末复习大纲", "off")
    assert row["content"] == text
    assert len(calls) == 1
