"""按审批记录回查当前库内原文，不使用客户端提交的标题或链接。"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas.knowledge import StudySource
from app.core.errors import ResourceNotFoundError
from app.domain.agent.models import ChangeProposal
from app.domain.knowledge.models import Document, DocumentChunk, KnowledgeBase, Note


def resolve_sources(session: Session, workspace_id: str, note_id: str) -> list[StudySource]:
    kb = session.scalar(
        select(Note.knowledge_base_id)
        .join(KnowledgeBase)
        .where(
            Note.id == note_id,
            Note.status == "active",
            Note.workspace_id == workspace_id,
            KnowledgeBase.status == "active",
            KnowledgeBase.workspace_id == workspace_id,
        )
    )
    if not kb:
        raise ResourceNotFoundError(details={"resource": "note"})
    records = session.scalar(
        select(ChangeProposal.evidence_snapshot).where(
            ChangeProposal.workspace_id == workspace_id,
            ChangeProposal.knowledge_base_id == kb,
            ChangeProposal.state == "approved",
            ChangeProposal.action == "create_note",
            ChangeProposal.payload["createdNoteId"].as_string() == note_id,
        )
    )
    if not records:
        return []
    ids = [r["sourceId"] for r in records if isinstance(r.get("sourceId"), str)]
    sources: dict[tuple[str, str], StudySource] = {}
    for note in session.scalars(
        select(Note).where(
            Note.id.in_(ids),
            Note.workspace_id == workspace_id,
            Note.knowledge_base_id == kb,
            Note.status == "active",
        )
    ):
        sources["note", note.id] = _excerpt(note.title, f"笔记 · v{note.version}", note.content)
    chunks = session.execute(
        select(DocumentChunk, Document.title)
        .join(Document)
        .where(
            DocumentChunk.id.in_(ids),
            DocumentChunk.workspace_id == workspace_id,
            Document.workspace_id == workspace_id,
            Document.knowledge_base_id == kb,
            Document.status == "indexed",
        )
    )
    for chunk, title in chunks:
        sources["document_chunk", chunk.id] = _excerpt(
            title, f"文档 · 第 {chunk.ordinal + 1} 段", chunk.content
        )
    return [
        sources.get(
            (str(r.get("sourceType")), str(r.get("sourceId"))), StudySource(available=False)
        )
        for r in records
    ]


def _excerpt(title: str, locator: str, content: str) -> StudySource:
    return StudySource(
        available=True,
        title=title,
        locator=locator,
        content=content[:8000],
        truncated=len(content) > 8000,
    )
