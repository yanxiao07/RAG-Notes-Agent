import { useEffect, useRef } from "react";
import {
  Bot,
  Check,
  PanelRightClose,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { ChangeProposal, Evidence } from "../api";
import { MarkdownContent } from "./MarkdownContent";
import { formatCompactDate, formatDateTime } from "./dates";
type InspectorProps = {
  evidence: Evidence | null;
  isSaving: boolean;
  proposal: ChangeProposal | null;
  onClose: () => void;
  onCreateProposal: () => void;
  onDecision: (decision: "approve" | "reject") => void;
};

export function Inspector({
  evidence,
  isSaving,
  proposal,
  onClose,
  onCreateProposal,
  onDecision,
}: InspectorProps) {
  return (
    <aside className="inspector" id="review-panel" aria-label="证据检查器">
      <header className="inspector-header">
        <div>
          <p className="eyebrow">来源快照</p>
          <h2>证据检查</h2>
        </div>
        <button
          aria-label="关闭来源"
          className="icon-button subtle"
          disabled={!evidence}
          onClick={onClose}
          title="关闭来源"
          type="button"
        >
          <PanelRightClose size={17} />
        </button>
      </header>
      {evidence ? (
        <div className="inspector-content">
          <div className="evidence-status">
            <span>
              {evidence.sourceType === "note" ? "笔记证据" : "文档证据"}
            </span>
            <strong>检索分 {evidence.score.toFixed(4)}</strong>
          </div>
          {evidence.sourceUrl && (
            <p
              className={`evidence-source-state ${evidence.sourceValidationState ?? "not_applicable"}`}
            >
              {evidence.sourceValidationState === "unavailable"
                ? "网页来源当前不可用，以下内容为已入库的历史证据。"
                : evidence.sourceIsApproved
                  ? "网页来源已验证，且命中受信任域名策略。"
                  : "网页来源已记录，当前引用仅使用已入库的证据内容。"}
            </p>
          )}
          <h3>{evidence.title}</h3>
          {evidence.quotes?.length ? (
            <SourceText evidence={evidence} />
          ) : (
            <MarkdownContent
              className="evidence-content"
              content={evidence.content}
            />
          )}
          <div className="locator">
            <span>来源定位</span>
            <code>{evidence.locator}</code>
          </div>
          <div className="inspector-divider" />
          <div className="agent-review">
            <div className="agent-review-heading">
              <Bot size={17} />
              <div>
                <h3>Agent 变更提议</h3>
                <p>所有写入必须先经确认。</p>
              </div>
            </div>
            {!proposal && (
              <button
                className="secondary-command full"
                disabled={isSaving}
                onClick={onCreateProposal}
                type="button"
              >
                <Sparkles size={16} />
                提议保存为学习笔记
              </button>
            )}
            {proposal && (
              <ProposalCard
                isSaving={isSaving}
                proposal={proposal}
                onDecision={onDecision}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="inspector-empty">
          <ShieldCheck size={28} aria-hidden="true" />
          <h3>选择一条证据</h3>
          <p>从检索结果选择内容后，可查看来源定位并发起受控的 Agent 变更。</p>
        </div>
      )}
    </aside>
  );
}

function ProposalCard({
  isSaving,
  proposal,
  onDecision,
}: {
  isSaving: boolean;
  proposal: ChangeProposal;
  onDecision: (decision: "approve" | "reject") => void;
}) {
  const expiresAt = proposal.expiresAt ? new Date(proposal.expiresAt) : null;
  const isExpired =
    proposal.state === "expired" ||
    (expiresAt !== null && expiresAt.getTime() <= Date.now());
  const stateLabel = isExpired
    ? "已过期"
    : proposal.state === "pending"
      ? "待审批"
      : proposal.state === "approved"
        ? "已批准"
        : "已拒绝";
  const riskLabel =
    proposal.riskLevel === "high"
      ? "高风险"
      : proposal.riskLevel === "medium"
        ? "中风险"
        : proposal.riskLevel === "low"
          ? "低风险"
          : proposal.riskLevel;
  const roleLabel: Record<string, string> = {
    viewer: "查看者",
    editor: "编辑者",
    approver: "审批者",
    owner: "所有者",
  };
  return (
    <div className="proposal-card">
      <div className="proposal-state">
        <span>{stateLabel}</span>
        <time>{formatCompactDate(proposal.updatedAt)}</time>
      </div>
      <div className="proposal-governance" aria-label="提议治理信息">
        <span className={`proposal-risk ${proposal.riskLevel}`}>
          风险：{riskLabel}
        </span>
        <span>
          所需角色：{roleLabel[proposal.requiredRole] ?? proposal.requiredRole}
        </span>
        {expiresAt && (
          <time className={isExpired ? "expired" : ""}>
            {isExpired
              ? "已过期"
              : `有效至 ${formatDateTime(proposal.expiresAt)}`}
          </time>
        )}
      </div>
      <MarkdownContent
        className="proposal-rationale"
        content={proposal.rationale}
      />
      {proposal.evidenceSnapshot.length > 0 && (
        <div className="proposal-evidence">
          <span className="proposal-section-label">依据快照</span>
          {proposal.evidenceSnapshot.map((item, index) => (
            <div
              className="proposal-evidence-item"
              key={`${item.sourceId ?? "evidence"}-${index}`}
            >
              <strong>{item.title ?? "未命名来源"}</strong>
              <code>{item.locator ?? item.sourceId ?? "未提供定位"}</code>
              {typeof item.score === "number" && (
                <span>{item.score.toFixed(4)}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {proposal.state === "pending" && !isExpired && (
        <div className="proposal-actions">
          <button
            className="approve-button"
            disabled={isSaving}
            onClick={() => onDecision("approve")}
            type="button"
          >
            <Check size={15} />
            批准
          </button>
          <button
            className="reject-button"
            disabled={isSaving}
            onClick={() => onDecision("reject")}
            type="button"
          >
            <X size={15} />
            拒绝
          </button>
        </div>
      )}
    </div>
  );
}

function SourceText({ evidence }: { evidence: Evidence }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector("mark")?.scrollIntoView({ block: "nearest" });
  }, [evidence]);
  const ranges = (evidence.quotes ?? [])
    .map((q) => ({ q, start: evidence.content.indexOf(q) }))
    .filter((r) => r.start >= 0 && r.q)
    .sort((a, b) => a.start - b.start);
  let cursor = 0;
  const pieces = [];
  for (const { q, start } of ranges) {
    if (start < cursor) continue;
    pieces.push(
      evidence.content.slice(cursor, start),
      <mark key={start}>{q}</mark>,
    );
    cursor = start + q.length;
  }
  return (
    <div ref={ref} className="quoted-source">
      {pieces}
      {evidence.content.slice(cursor)}
    </div>
  );
}
