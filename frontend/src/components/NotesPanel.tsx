import { StudySession } from "./StudySession";
import { useState } from "react";
import {
  ExternalLink,
  FileText,
  FileType2,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { KnowledgeDocument, Note } from "../api";
import { formatCompactDate } from "./dates";
type NotesPanelProps = {
  library: string;
  documents: KnowledgeDocument[];
  notes: Note[];
  retryingDocumentId: string | null;
  revalidatingDocumentId: string | null;
  onEdit: (note: Note) => void;
  onRetryDocument: (document: KnowledgeDocument) => void;
  onRevalidateDocument: (document: KnowledgeDocument) => void;
  onArchiveDocument: (document: KnowledgeDocument) => void;
  onReadDocument: (document: KnowledgeDocument) => void;
};

export function NotesPanel({
  library,
  documents: allDocs,
  notes: allNotes,
  retryingDocumentId,
  revalidatingDocumentId,
  onEdit,
  onRetryDocument,
  onRevalidateDocument,
  onArchiveDocument,
  onReadDocument,
}: NotesPanelProps) {
  const [deck, setDeck] = useState<Note[]>([]);
  const [term, setTerm] = useState("");
  const query = term.toLocaleLowerCase().trim();
  const documents = allDocs.filter((d) =>
    d.title.toLocaleLowerCase().includes(query),
  );
  const notes = allNotes.filter((n) =>
    (n.title + " " + n.content).toLocaleLowerCase().includes(query),
  );
  return (
    <section className="notes-panel" aria-label="资料库">
      <div className="table-header">
        <div>
          <h2>资料与笔记</h2>
        </div>
        <input
          className="material-search"
          type="search"
          aria-label="筛选资料"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="搜索标题或笔记正文"
        />
      </div>
      <section className="material-section" aria-label="已导入文档">
        <div className="material-section-heading">
          <span>已导入文档</span>
          <span>{documents.length}</span>
        </div>
        {query && !documents.length ? (
          <p>没有匹配结果</p>
        ) : documents.length === 0 ? (
          <div className="documents-empty">
            <FileType2 size={22} aria-hidden="true" />
            <p>
              导入 TXT、Markdown、PDF 或 DOCX 后，系统会解析并建立可检索证据。
            </p>
          </div>
        ) : (
          <div
            className="documents-table"
            role="table"
            aria-label="已导入文档列表"
          >
            <div className="documents-table-head" role="row">
              <span>文件</span>
              <span>类型</span>
              <span>入库状态</span>
              <span>更新</span>
              <span aria-label="操作" />
            </div>
            {documents.map((document) => (
              <article
                className="documents-table-row"
                key={document.id}
                role="row"
              >
                <strong>
                  <FileText size={15} aria-hidden="true" />
                  {document.title}
                  {document.sourceUrl &&
                    (document.sourceValidationState === "unavailable" ? (
                      <span
                        aria-label="来源当前不可用"
                        className="document-source-unavailable"
                        title="来源当前不可用，仍可阅读已入库的历史内容"
                      >
                        来源不可用
                      </span>
                    ) : (
                      <a
                        className="document-source-link"
                        href={document.sourceRedirectUrl ?? document.sourceUrl}
                        rel="noreferrer"
                        target="_blank"
                        title="打开已验证的来源"
                      >
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    ))}
                </strong>
                <span>
                  {document.sourceType === "webpage"
                    ? "网页"
                    : document.sourceType}
                  {document.sourceType === "webpage" && (
                    <>
                      <small
                        className={`source-validation-state ${document.sourceValidationState}`}
                        title={sourceValidationTitle(document)}
                      >
                        {sourceValidationLabel(document)}
                      </small>
                      {document.webContentState === "changed" && (
                        <small
                          className="source-validation-state content-changed"
                          title="外部网页正文已变化；当前仍引用已入库的历史版本，请确认后手动重新导入。"
                        >
                          内容已变化
                        </small>
                      )}
                    </>
                  )}
                </span>
                <span className={`document-status ${document.status}`}>
                  {documentStatusLabel(document.status)}
                </span>
                <time>{formatCompactDate(document.updatedAt)}</time>
                <div className="document-actions">
                  <button
                    className="read-document-button"
                    onClick={() => onReadDocument(document)}
                    type="button"
                  >
                    阅读
                  </button>
                  {document.status === "failed" && (
                    <button
                      className="retry-document-button"
                      disabled={retryingDocumentId === document.id}
                      onClick={() => onRetryDocument(document)}
                      type="button"
                    >
                      {retryingDocumentId === document.id ? "重试中" : "重试"}
                    </button>
                  )}
                  {document.sourceType === "webpage" && (
                    <button
                      aria-label={`复核来源 ${document.title}`}
                      className="icon-button subtle"
                      disabled={
                        document.status !== "indexed" ||
                        revalidatingDocumentId === document.id
                      }
                      onClick={() => onRevalidateDocument(document)}
                      title={
                        document.status !== "indexed"
                          ? "文档入库完成后可复核来源"
                          : "重新校验网页来源"
                      }
                      type="button"
                    >
                      <RefreshCw
                        className={
                          revalidatingDocumentId === document.id
                            ? "is-spinning"
                            : undefined
                        }
                        size={14}
                      />
                    </button>
                  )}
                  <button
                    aria-label={`删除文档 ${document.title}`}
                    className="icon-button subtle danger"
                    disabled={document.status === "processing"}
                    onClick={() => onArchiveDocument(document)}
                    title={
                      document.status === "processing"
                        ? "处理中不可删除"
                        : "删除已导入文档"
                    }
                    type="button"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="material-section" aria-label="笔记资料">
        <div className="material-section-heading">
          <span>学习笔记</span>
          <button
            type="button"
            className="study-start"
            disabled={!notes.length}
            onClick={() => setDeck(notes)}
          >
            开始复习
          </button>
          {deck.length > 0 && (
            <StudySession
              library={library}
              notes={deck}
              onClose={() => setDeck([])}
            />
          )}
          <span>{notes.length}</span>
        </div>
        {query && !notes.length ? (
          <p>没有匹配结果</p>
        ) : notes.length === 0 ? (
          <div className="notes-empty">
            <FileText size={26} aria-hidden="true" />
            <p>还没有笔记。将研究结论、来源和判断写入这里，供后续检索使用。</p>
          </div>
        ) : (
          <div className="notes-table" role="table" aria-label="笔记列表">
            <div className="notes-table-head" role="row">
              <span>标题</span>
              <span>内容摘要</span>
              <span>版本</span>
              <span>更新</span>
              <span aria-label="操作" />
            </div>
            {notes.map((note) => (
              <article className="notes-table-row" key={note.id} role="row">
                <strong>
                  <button
                    className="study-link"
                    aria-label={"复习 " + note.title}
                    onClick={() => setDeck([note])}
                  >
                    {note.title}
                  </button>
                </strong>
                <p>{note.content || "空笔记"}</p>
                <span>v{note.version}</span>
                <time>{formatCompactDate(note.updatedAt)}</time>
                <button
                  aria-label={`编辑笔记 ${note.title}`}
                  className="icon-button subtle"
                  onClick={() => onEdit(note)}
                  title="编辑笔记"
                  type="button"
                >
                  <Pencil size={14} />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

function documentStatusLabel(status: KnowledgeDocument["status"]) {
  const labels: Record<KnowledgeDocument["status"], string> = {
    failed: "失败",
    indexed: "已入库",
    processing: "处理中",
    queued: "排队中",
    archived: "已归档",
  };
  return labels[status];
}

function sourceValidationLabel(document: KnowledgeDocument) {
  const labels: Record<string, string> = {
    pending: "来源复核中",
    valid: document.sourceIsApproved ? "来源已验证" : "链接可用",
    unavailable: "来源不可用",
    unchecked: "未校验",
  };
  return labels[document.sourceValidationState] ?? "来源待确认";
}

function sourceValidationTitle(document: KnowledgeDocument) {
  if (document.sourceValidationState === "valid") {
    const status = document.sourceValidationStatusCode
      ? `HTTP ${document.sourceValidationStatusCode}`
      : "已完成连通性校验";
    return document.sourceIsApproved ? `${status}，命中受信任域名策略` : status;
  }
  if (document.sourceValidationErrorCode) {
    return `校验状态：${document.sourceValidationErrorCode}`;
  }
  return sourceValidationLabel(document);
}
