"""课程问答的流式结果、引用和预算边界。"""

import pytest
from fastapi.testclient import TestClient

from app.application.retrieval_service import RetrievalService
from app.core.config import get_settings
from app.rag.retrieval import Evidence


def ask(client: TestClient, query: str) -> tuple[str, dict]:
    kb = client.post("/api/v1/knowledge-bases", json={"name": "课设"}).json()["id"]
    cid = client.post(
        "/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "核验"}
    ).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    stream = client.post(path, json={"content": query, "explainRetrieval": True})
    assert "event: completed" in stream.text
    return stream.text, client.get(path).json()["items"][-1]


def simulate(monkeypatch: pytest.MonkeyPatch, batches: list[list[str]]) -> list[str]:
    calls: list[str] = []

    def search(self, session, *, query, **kwargs):
        calls.append(query)
        return [
            Evidence("note", str(i), "通知", text, 1.0, "note:" + str(hash(text)))
            for i, text in enumerate(batches[len(calls) - 1])
        ]

    monkeypatch.setattr(RetrievalService, "search", search)
    return calls


def test_followup_only_for_missing_grade(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = simulate(monkeypatch, [["平时成绩占30%。"], ["期末成绩占70%。", "平时成绩占30%。"]])
    stream, msg = ask(client, "期末成绩和平时成绩各占多少？")
    assert len(calls) == 2 and "期末成绩" in calls[1] and "平时" not in calls[1]
    assert "补检" in stream and "70%" in msg["content"] and "30%" in msg["content"]
    assert len(msg["citations"]) == 2
    for item in msg["citations"]:
        assert f"[{item['citationIndex']}]" in msg["content"]


def test_conflict_and_truncated_conflict(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    rows = ["报告提交截止时间为6月18日。", "报告提交截止时间为6月21日。"]
    simulate(monkeypatch, [rows, ["说明" * 300 + row for row in rows]])
    query = "报告何时截止？"
    _, msg = ask(client, query)
    assert "冲突" in msg["content"] and len(msg["citations"]) == 2
    monkeypatch.setattr(get_settings(), "rag_context_max_tokens", 128)
    _, msg = ask(client, query)
    assert "冲突" in msg["content"] and not msg["citations"]


def test_clarification_skips_search(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    calls = simulate(monkeypatch, [])
    _, msg = ask(client, "什么时候截止？")
    assert not calls and "报告" in msg["content"] and not msg["citations"]


def test_partial_when_followup_disabled(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "agentic_rag_max_steps", 1)
    calls = simulate(monkeypatch, [["平时成绩占30%。"]])
    _, msg = ask(client, "期末成绩和平时成绩各占多少？")
    assert len(calls) == 1 and "无法确认" in msg["content"] and "期末成绩" in msg["content"]


def test_research_uses_missing_fields_instead_of_candidate_count(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = simulate(
        monkeypatch, [["平时成绩占30%。", "无关资料", "其他资料"], ["期末成绩占70%。"]]
    )
    kb = client.post("/api/v1/knowledge-bases", json={"name": "研究"}).json()["id"]
    response = client.post(
        "/api/v1/agent/runs/research",
        json={
            "knowledgeBaseId": kb,
            "query": "期末成绩和平时成绩各占多少？",
            "agenticMode": "auto",
        },
    )
    assert response.status_code == 201
    assert len(calls) == 2 and "期末成绩" in calls[1] and "平时" not in calls[1]
    output = response.json()["outputJson"]
    assert output["agentic"]["decision"]["reason"] == "facts_answer"
    assert output["data"]["evidenceCount"] == 4
    assert "平时成绩占30%" not in response.text


def test_fragmented_external_claims_never_leak_invalid_numbers_or_unused_sources(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    simulate(monkeypatch, [["请假需要审批。", "带薪休假为5天。"]])

    class Generated:
        name = "openai_compatible"
        model_name = "test"

        def stream_answer(self, **kwargs):
            yield "带薪休假为5天。["
            yield "2]\n带薪休假为15天。[2]\n没有审批限制。[99]\n无来源推断。"

    monkeypatch.setattr(
        "app.application.conversation_service.build_llm_provider", lambda settings: Generated()
    )
    stream, msg = ask(client, "带薪休假有什么规定？")
    assert "5天" in msg["content"] and "未通过" in msg["content"]
    assert not any(bad in stream for bad in ["15天", "[99]", "无来源推断"])
    assert stream.count("event: citation") == 1
    assert [item["citationIndex"] for item in msg["citations"]] == [2]


def test_clarification_answer_resolves_in_same_conversation(client: TestClient) -> None:
    kb = client.post("/api/v1/knowledge-bases", json={"name": "课程设计"}).json()["id"]
    for title, text in [
        ("报告通知", "报告提交截止日期为6月18日。"),
        ("答辩通知", "答辩日期为6月21日。"),
    ]:
        assert client.post(
            f"/api/v1/knowledge-bases/{kb}/notes", json={"title": title, "content": text}
        ).is_success
    cid = client.post(
        "/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "核验"}
    ).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    for question in ("什么时候截止？", "我问的是报告提交"):
        assert "event: completed" in client.post(path, json={"content": question}).text
    messages = client.get(path).json()["items"]
    assert messages[-2]["content"] == "我问的是报告提交"
    assert "报告截止日期" in messages[-1]["content"]
    assert "6月18日" in messages[-1]["content"] and "6月21日" not in messages[-1]["content"]
    assert len(messages[-1]["citations"]) == 1
