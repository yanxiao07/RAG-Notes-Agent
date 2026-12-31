"""Agent 提议风险、最小证据快照和审批角色测试。"""

from datetime import UTC, datetime, timedelta
from typing import cast

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.domain.agent.models import ChangeProposal


def create_knowledge_base(client: TestClient) -> dict[str, object]:
    response = client.post("/api/v1/knowledge-bases", json={"name": "审批治理测试库"})
    assert response.status_code == 201
    return response.json()


def create_proposal(client: TestClient, knowledge_base_id: str) -> dict[str, object]:
    response = client.post(
        "/api/v1/agent/note-proposals",
        json={
            "knowledgeBaseId": knowledge_base_id,
            "title": "待审批笔记",
            "content": "只在批准后写入。",
            "rationale": "验证风险治理。",
            "evidenceSnapshot": [
                {
                    "sourceType": "document_chunk",
                    "sourceId": "chunk-1",
                    "title": "研究资料",
                    "locator": "document:doc-1:chunk:0",
                    "score": 0.92,
                    "content": "不应写入快照的正文",
                }
            ],
        },
    )
    assert response.status_code == 201
    return cast(dict[str, object], response.json()["proposal"])


def test_proposal_contains_risk_and_minimal_evidence_snapshot(client: TestClient) -> None:
    knowledge_base = create_knowledge_base(client)
    proposal = create_proposal(client, str(knowledge_base["id"]))

    assert proposal["riskLevel"] == "medium"
    assert proposal["requiredRole"] == "approver"
    evidence = proposal["evidenceSnapshot"]
    assert isinstance(evidence, list)
    assert len(evidence) == 1
    assert isinstance(evidence[0], dict)
    assert "content" not in evidence[0]
    assert proposal["expiresAt"] is not None


def test_insufficient_claimed_role_cannot_approve(client: TestClient) -> None:
    knowledge_base = create_knowledge_base(client)
    proposal = create_proposal(client, str(knowledge_base["id"]))
    response = client.post(
        f"/api/v1/change-proposals/{proposal['id']}/approve",
        headers={"X-Actor-ID": "editor", "X-Actor-Role": "viewer"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "PROCESSING_ERROR"


def test_expired_proposal_is_not_executable(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    knowledge_base = create_knowledge_base(client)
    proposal = create_proposal(client, str(knowledge_base["id"]))
    with session_factory() as session:
        item = session.scalar(select(ChangeProposal).where(ChangeProposal.id == proposal["id"]))
        assert item is not None
        item.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        session.commit()

    response = client.post(f"/api/v1/change-proposals/{proposal['id']}/approve")
    assert response.status_code == 410
    assert response.json()["error"]["code"] == "PROPOSAL_EXPIRED"


def test_learning_note_sources_are_scoped_and_live(client: TestClient) -> None:
    kb = create_knowledge_base(client)["id"]
    other = client.post("/api/v1/knowledge-bases", json={"name": "第二门课"}).json()["id"]

    def note(base: object, text: str) -> str:
        result = client.post(
            f"/api/v1/knowledge-bases/{base}/notes", json={"title": "同名资料", "content": text}
        )
        assert result.status_code == 201
        return str(result.json()["id"])

    local = note(kb, "课程原文")
    foreign = note(other, "跨库正文")
    assert client.get(f"/api/v1/notes/{local}/sources").json() == []
    response = client.post(
        "/api/v1/agent/note-proposals",
        json={
            "knowledgeBaseId": kb,
            "title": "学习笔记",
            "content": "结论",
            "rationale": "课堂总结",
            "evidenceSnapshot": [
                {"sourceType": "note", "sourceId": key, "title": "伪造标题"}
                for key in [local, foreign]
            ],
        },
    )
    pid = response.json()["proposal"]["id"]
    approved = client.post(f"/api/v1/change-proposals/{pid}/approve").json()
    created = approved["payload"]["createdNoteId"]
    result = client.get(f"/api/v1/notes/{created}/sources")
    assert result.status_code == 200
    assert result.json()[0]["content"] == "课程原文"
    assert result.json()[0]["title"] == "同名资料"
    assert result.json()[1]["available"] is False
    assert "跨库正文" not in result.text and "伪造标题" not in result.text


def test_study_source_from_ingested_document(client: TestClient) -> None:
    kb = create_knowledge_base(client)["id"]
    client.post(
        "/api/v1/documents/upload",
        data={"knowledge_base_id": str(kb)},
        files={"file": ("course.txt", "操作系统实验报告提交截止日期是六月十日。", "text/plain")},
    )
    evidence = client.post(
        "/api/v1/retrieval/search",
        json={"knowledgeBaseId": kb, "query": "操作系统实验报告提交截止日期", "limit": 4},
    ).json()["evidences"][0]
    pid = client.post(
        "/api/v1/agent/note-proposals",
        json={
            "knowledgeBaseId": kb,
            "title": "实验报告",
            "content": "六月十日",
            "rationale": "复习",
            "evidenceSnapshot": [evidence],
        },
    ).json()["proposal"]["id"]
    nid = client.post(f"/api/v1/change-proposals/{pid}/approve").json()["payload"]["createdNoteId"]
    source = client.get(f"/api/v1/notes/{nid}/sources").json()[0]
    assert source["available"] and source["title"] == "course.txt"
    assert "六月十日" in source["content"]
