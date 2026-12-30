import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type {
  Conversation,
  ExtensionCatalog,
  KnowledgeBase,
  KnowledgeDocument,
  KnowledgeDocumentDetail,
  Note,
} from "../api";
import { MarkdownContent } from "./MarkdownContent";
import { Modal } from "./Modal";
export function KnowledgeBaseModal({
  isSaving,
  onClose,
  onSubmit,
}: {
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal onClose={onClose} title="新建知识库">
      <form className="modal-form" onSubmit={onSubmit}>
        <label htmlFor="knowledgeBaseName">名称</label>
        <input
          autoFocus
          id="knowledgeBaseName"
          name="knowledgeBaseName"
          placeholder="例如：产品研究"
          required
        />
        <label htmlFor="knowledgeBaseDescription">说明</label>
        <textarea
          id="knowledgeBaseDescription"
          name="knowledgeBaseDescription"
          placeholder="说明资料边界、研究主题或协作目标（可选）"
          rows={4}
        />
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button className="primary-command" disabled={isSaving} type="submit">
            创建知识库
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RenameKnowledgeBaseModal({
  isSaving,
  knowledgeBase,
  onClose,
  onSubmit,
}: {
  isSaving: boolean;
  knowledgeBase: KnowledgeBase;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal onClose={onClose} title="编辑知识库">
      <form className="modal-form" onSubmit={onSubmit}>
        <label htmlFor="renameKnowledgeBaseName">名称</label>
        <input
          autoFocus
          defaultValue={knowledgeBase.name}
          id="renameKnowledgeBaseName"
          name="knowledgeBaseName"
          required
        />
        <label htmlFor="renameKnowledgeBaseDescription">说明</label>
        <textarea
          defaultValue={knowledgeBase.description ?? ""}
          id="renameKnowledgeBaseDescription"
          name="knowledgeBaseDescription"
          rows={4}
        />
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button className="primary-command" disabled={isSaving} type="submit">
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ArchiveKnowledgeBaseModal({
  isSaving,
  knowledgeBase,
  onClose,
  onConfirm,
}: {
  isSaving: boolean;
  knowledgeBase: KnowledgeBase;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal onClose={onClose} title="归档知识库">
      <div className="modal-form">
        <p className="form-context">
          将“{knowledgeBase.name}
          ”归档后，它不再出现在工作区，也不会参与后续检索和问答。
        </p>
        <p className="form-context">历史资料和审计记录会保留，以便追溯。</p>
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="reject-button"
            disabled={isSaving}
            onClick={onConfirm}
            type="button"
          >
            归档
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function RenameConversationModal({
  conversation,
  isSaving,
  onClose,
  onSubmit,
}: {
  conversation: Conversation;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal onClose={onClose} title="重命名问答">
      <form className="modal-form" onSubmit={onSubmit}>
        <label htmlFor="conversationTitle">标题</label>
        <input
          autoFocus
          defaultValue={conversation.title}
          id="conversationTitle"
          name="conversationTitle"
          maxLength={240}
          required
        />
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button className="primary-command" disabled={isSaving} type="submit">
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ArchiveConversationModal({
  conversation,
  isSaving,
  onClose,
  onConfirm,
}: {
  conversation: Conversation;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal onClose={onClose} title="归档问答">
      <div className="modal-form">
        <p className="form-context">
          将“{conversation.title}
          ”归档后，它会从历史列表中移除，问答消息和引用仍会保留。
        </p>
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="reject-button"
            disabled={isSaving}
            onClick={onConfirm}
            type="button"
          >
            归档
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ArchiveDocumentModal({
  document,
  isSaving,
  onClose,
  onConfirm,
}: {
  document: KnowledgeDocument;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal onClose={onClose} title="删除已导入文档">
      <div className="modal-form">
        <p className="form-context">
          将“{document.title}”从当前知识库和检索索引中移除。
        </p>
        <p className="form-context">
          原始内容会保留在归档记录中，同一文件之后可以重新导入。
        </p>
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="reject-button"
            disabled={isSaving}
            onClick={onConfirm}
            type="button"
          >
            删除并归档
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DocumentReaderModal({
  document,
  detail,
  documents,
  isSaving,
  onClose,
  onUpdateGovernance,
}: {
  document: KnowledgeDocument;
  detail: KnowledgeDocumentDetail | null;
  documents: KnowledgeDocument[];
  isSaving: boolean;
  onClose: () => void;
  onUpdateGovernance: (
    document: KnowledgeDocument,
    payload: {
      sourceTrustLevel: "verified" | "standard" | "unverified";
      effectiveAt: string | null;
      expiresAt: string | null;
      conflictState: "none" | "conflicted";
      supersedesDocumentId: string | null;
    },
  ) => void;
}) {
  const [isGovernanceOpen, setIsGovernanceOpen] = useState(false);
  const [sourceTrustLevel, setSourceTrustLevel] = useState(
    normalizeTrustLevel(document.sourceTrustLevel),
  );
  const [effectiveAt, setEffectiveAt] = useState(
    toDateTimeLocalValue(document.effectiveAt),
  );
  const [expiresAt, setExpiresAt] = useState(
    toDateTimeLocalValue(document.expiresAt),
  );
  const [conflictState, setConflictState] = useState(
    normalizeConflictState(document.conflictState),
  );
  const [supersedesDocumentId, setSupersedesDocumentId] = useState(
    document.supersedesDocumentId ?? "",
  );

  useEffect(() => {
    setIsGovernanceOpen(false);
    setSourceTrustLevel(normalizeTrustLevel(document.sourceTrustLevel));
    setEffectiveAt(toDateTimeLocalValue(document.effectiveAt));
    setExpiresAt(toDateTimeLocalValue(document.expiresAt));
    setConflictState(normalizeConflictState(document.conflictState));
    setSupersedesDocumentId(document.supersedesDocumentId ?? "");
  }, [document.id]);

  const eligiblePredecessors = documents.filter(
    (candidate) =>
      candidate.id !== document.id &&
      candidate.knowledgeBaseId === document.knowledgeBaseId &&
      candidate.status !== "archived",
  );

  function handleGovernanceSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onUpdateGovernance(document, {
      sourceTrustLevel,
      effectiveAt: toIsoTimestamp(effectiveAt),
      expiresAt: toIsoTimestamp(expiresAt),
      conflictState,
      supersedesDocumentId: supersedesDocumentId || null,
    });
  }

  return (
    <Modal
      className="reader-modal"
      onClose={onClose}
      title={`阅读：${document.title}`}
    >
      <div className="document-reader">
        <div className="document-reader-meta">
          <span className="document-reader-type">
            {documentReaderSourceLabel(document.sourceType)}
          </span>
          <span className="document-reader-status">
            {document.status === "indexed"
              ? "已入库"
              : documentReaderStatusLabel(document.status)}
          </span>
          {document.webContentState === "changed" && (
            <span className="document-reader-change-warning">
              网页正文已变化，当前显示的是已入库历史版本
            </span>
          )}
          {document.sourceUrl &&
            (document.sourceValidationState === "unavailable" ? (
              <span className="document-reader-source unavailable">
                原始来源当前不可用
              </span>
            ) : (
              <a
                className="document-reader-source"
                href={document.sourceRedirectUrl ?? document.sourceUrl}
                rel="noreferrer"
                target="_blank"
              >
                打开来源
              </a>
            ))}
        </div>
        <section className="document-governance" aria-label="资料治理">
          <div className="document-governance-summary">
            <div>
              <strong>资料治理</strong>
              <span>
                {documentTrustLabel(document.sourceTrustLevel)} ·
                {document.effectiveAt ? " 已设生效时间" : " 即刻生效"} ·
                {document.conflictState === "conflicted"
                  ? " 存在冲突"
                  : " 无冲突"}
              </span>
            </div>
            <button
              aria-expanded={isGovernanceOpen}
              className="secondary-command governance-toggle"
              onClick={() => setIsGovernanceOpen((open) => !open)}
              type="button"
            >
              {isGovernanceOpen ? "收起" : "编辑"}
            </button>
          </div>
          {isGovernanceOpen && (
            <form
              className="document-governance-form"
              onSubmit={handleGovernanceSubmit}
            >
              <p>
                用于调整检索证据优先级；过期或冲突资料仍保留为可追溯历史证据。
              </p>
              <div className="document-governance-fields">
                <label>
                  来源可信度
                  <select
                    disabled={isSaving}
                    onChange={(event) =>
                      setSourceTrustLevel(
                        event.target.value as
                          "verified" | "standard" | "unverified",
                      )
                    }
                    value={sourceTrustLevel}
                  >
                    <option value="verified">已核验</option>
                    <option value="standard">常规</option>
                    <option value="unverified">未核验</option>
                  </select>
                </label>
                <label>
                  冲突状态
                  <select
                    disabled={isSaving}
                    onChange={(event) =>
                      setConflictState(
                        event.target.value as "none" | "conflicted",
                      )
                    }
                    value={conflictState}
                  >
                    <option value="none">无冲突</option>
                    <option value="conflicted">存在冲突</option>
                  </select>
                </label>
                <label>
                  生效时间
                  <input
                    disabled={isSaving}
                    onChange={(event) => setEffectiveAt(event.target.value)}
                    type="datetime-local"
                    value={effectiveAt}
                  />
                </label>
                <label>
                  到期时间
                  <input
                    disabled={isSaving}
                    onChange={(event) => setExpiresAt(event.target.value)}
                    type="datetime-local"
                    value={expiresAt}
                  />
                </label>
                <label className="document-governance-replacement">
                  替代哪份资料
                  <select
                    disabled={isSaving}
                    onChange={(event) =>
                      setSupersedesDocumentId(event.target.value)
                    }
                    value={supersedesDocumentId}
                  >
                    <option value="">不替代其他资料</option>
                    {eligiblePredecessors.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="document-governance-actions">
                <span>版本 {document.governanceVersion}</span>
                <button
                  className="primary-command"
                  disabled={isSaving}
                  type="submit"
                >
                  {isSaving ? "保存中..." : "保存治理设置"}
                </button>
              </div>
            </form>
          )}
        </section>
        {detail ? (
          <MarkdownContent
            className="document-reader-content"
            content={detail.rawContent}
          />
        ) : (
          <div className="document-reader-loading">正在读取文档内容…</div>
        )}
      </div>
    </Modal>
  );
}

function normalizeTrustLevel(
  value: KnowledgeDocument["sourceTrustLevel"],
): "verified" | "standard" | "unverified" {
  return value === "verified" || value === "unverified" ? value : "standard";
}

function normalizeConflictState(
  value: KnowledgeDocument["conflictState"],
): "none" | "conflicted" {
  return value === "conflicted" ? "conflicted" : "none";
}

function toDateTimeLocalValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const timezoneOffset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - timezoneOffset).toISOString().slice(0, 16);
}

function toIsoTimestamp(value: string) {
  return value ? new Date(value).toISOString() : null;
}

function documentTrustLabel(value: KnowledgeDocument["sourceTrustLevel"]) {
  const labels: Record<string, string> = {
    verified: "已核验来源",
    standard: "常规来源",
    unverified: "未核验来源",
  };
  return labels[value] ?? "常规来源";
}

function documentReaderSourceLabel(
  sourceType: KnowledgeDocument["sourceType"],
) {
  const labels: Record<KnowledgeDocument["sourceType"], string> = {
    plain_text: "TXT",
    markdown: "Markdown",
    pdf: "PDF",
    docx: "DOCX",
    webpage: "网页",
  };
  return labels[sourceType];
}

function documentReaderStatusLabel(status: KnowledgeDocument["status"]) {
  const labels: Record<KnowledgeDocument["status"], string> = {
    failed: "失败",
    indexed: "已入库",
    processing: "处理中",
    queued: "排队中",
    archived: "已归档",
  };
  return labels[status];
}

export function NoteModal({
  disabled,
  isSaving,
  knowledgeBaseName,
  note,
  onClose,
  onSubmit,
}: {
  disabled?: boolean;
  isSaving: boolean;
  knowledgeBaseName: string;
  note?: Note;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal onClose={onClose} title={note ? "编辑笔记" : "新建笔记"}>
      <form className="modal-form" onSubmit={onSubmit}>
        <p className="form-context">写入：{knowledgeBaseName}</p>
        <label htmlFor="noteTitle">标题</label>
        <input
          autoFocus
          disabled={disabled}
          id="noteTitle"
          name="noteTitle"
          defaultValue={note?.title}
          placeholder="记录一个可检索的结论"
          required
        />
        <label htmlFor="noteContent">内容</label>
        <textarea
          disabled={disabled}
          id="noteContent"
          name="noteContent"
          defaultValue={note?.content}
          placeholder="写下事实、判断、来源与待验证的问题..."
          rows={10}
        />
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="primary-command"
            disabled={disabled || isSaving}
            type="submit"
          >
            {note ? "保存修改" : "保存笔记"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function UploadModal({
  chunkers,
  disabled,
  isSaving,
  knowledgeBaseName,
  onClose,
  onSubmit,
}: {
  chunkers: ExtensionCatalog["chunkers"];
  disabled: boolean;
  isSaving: boolean;
  knowledgeBaseName: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal onClose={onClose} title="导入资料">
      <form className="modal-form" onSubmit={onSubmit}>
        <p className="form-context">导入到：{knowledgeBaseName}</p>
        <p className="form-section-label">导入方式</p>
        <label htmlFor="uploadUrl">网页 URL（可选）</label>
        <input
          disabled={disabled || isSaving}
          id="uploadUrl"
          name="url"
          placeholder="https://example.com/article"
          type="url"
        />
        <label htmlFor="uploadTitle">网页标题（可选）</label>
        <input
          disabled={disabled || isSaving}
          id="uploadTitle"
          name="title"
          placeholder="默认使用网页标题"
          type="text"
        />
        <label htmlFor="uploadFile">选择文件</label>
        <input
          accept=".txt,.md,.markdown,.pdf,.docx"
          disabled={disabled || isSaving}
          id="uploadFile"
          name="file"
          type="file"
        />
        <label htmlFor="uploadChunker">文本切分策略</label>
        <select
          defaultValue={chunkers[0]?.name ?? "structured"}
          disabled={disabled || isSaving || chunkers.length === 0}
          id="uploadChunker"
          name="chunker"
        >
          {chunkers.map((chunker) => (
            <option key={chunker.name} value={chunker.name}>
              {chunker.name} (v{chunker.version})
            </option>
          ))}
        </select>
        {chunkers.length === 0 && (
          <p className="upload-hint">
            当前未读取到切分策略目录。请检查服务端扩展部署后重试。
          </p>
        )}
        <p className="upload-hint">
          支持网页 URL、TXT、Markdown、PDF、DOCX，单文件最大 25
          MB。导入后将自动抓取或解析、切块并建立索引。
        </p>
        <div className="modal-actions">
          <button className="secondary-command" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="primary-command"
            disabled={disabled || isSaving || chunkers.length === 0}
            type="submit"
          >
            开始导入
          </button>
        </div>
      </form>
    </Modal>
  );
}
