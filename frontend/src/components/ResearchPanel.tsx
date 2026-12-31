import { Experiment } from "./Experiment";
import type { FormEvent } from "react";
import {
  Bot,
  ChevronRight,
  ListFilter,
  Network,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AgentRuntimeEvent,
  AgentRuntimeRun,
  Evidence,
  RetrievalDiagnostics,
} from "../api";
import { markdownToPlainText } from "./MarkdownContent";
type ResearchPanelProps = {
  isRuntimeRunning: boolean;
  disabled: boolean;
  isSaving: boolean;
  lastQuery: string;
  retrieverName: string | null;
  resultCount: number;
  retrievalDiagnostics: RetrievalDiagnostics | null;
  selectedEvidence: Evidence | null;
  evidences: Evidence[];
  runtimeEvents: AgentRuntimeEvent[];
  runtimeRun: AgentRuntimeRun | null;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  onRunAgent: (query: string, agenticMode: "auto" | "force" | "off") => void;
  onSelectEvidence: (evidence: Evidence) => void;
};

export function ResearchPanel({
  isRuntimeRunning,
  disabled,
  isSaving,
  lastQuery,
  retrieverName,
  resultCount,
  retrievalDiagnostics,
  selectedEvidence,
  evidences,
  runtimeEvents,
  runtimeRun,
  onSearch,
  onSelectEvidence,
  onRunAgent,
}: ResearchPanelProps) {
  const strategy = retrievalDiagnostics?.queryStrategy;
  const strategyName = {
    disabled: "改写关闭",
    direct: "原句检索",
    standard: "常规改写",
    step_back: "Step-back",
    hyde: "HyDE",
  };
  function handleResearchSubmit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const action =
      submitter instanceof HTMLButtonElement ? submitter.value : "search";
    if (action === "agent") {
      event.preventDefault();
      const query = String(form.get("query") ?? "").trim();
      const agenticMode = String(form.get("agenticMode") ?? "auto") as
        "auto" | "force" | "off";
      if (query) onRunAgent(query, agenticMode);
      return;
    }
    onSearch(event);
  }
  return (
    <section className="research-panel" aria-label="证据检索">
      <div className="research-intro">
        <div>
          <p className="eyebrow">
            <Sparkles size={14} aria-hidden="true" />
            Evidence retrieval
          </p>
          <h2>检索实验室</h2>
          <p>输入问题查看召回片段，或运行 Agent 分步检索。</p>
        </div>
        <div className="method-note">
          <ListFilter size={15} aria-hidden="true" />
          <span>{retrieverName ?? "尚未检索"}</span>
        </div>
      </div>
      <form className="research-composer" onSubmit={handleResearchSubmit}>
        <Search size={20} aria-hidden="true" />
        <input
          aria-label="检索知识库"
          disabled={disabled}
          name="query"
          placeholder="提出一个关于当前知识库的问题"
        />
        <select
          aria-label="Agent 检索模式"
          className="agentic-mode-select"
          defaultValue="auto"
          disabled={disabled || isRuntimeRunning}
          name="agenticMode"
          title="Agent 检索模式"
        >
          <option value="auto">自动判断</option>
          <option value="force">有限再检索</option>
          <option value="off">单步检索</option>
        </select>
        <button
          disabled={disabled || isSaving}
          name="action"
          type="submit"
          value="search"
        >
          检索证据
        </button>
        <button
          className="research-agent-button"
          disabled={disabled || isRuntimeRunning}
          name="action"
          type="submit"
          value="agent"
        >
          <Bot size={15} aria-hidden="true" />
          {isRuntimeRunning ? "Agent 运行中" : "运行 Agent"}
        </button>
      </form>
      {strategy && retrievalDiagnostics && (
        <div className="strategy-note" role="status">
          <strong>
            {strategyName[strategy]} ·{" "}
            {retrievalDiagnostics.expansionFallback
              ? "已回退原句"
              : retrievalDiagnostics.queryVariantCount + " 路"}
          </strong>
          <span>
            {retrievalDiagnostics.expansionFallback
              ? "扩展未成功，仅使用原问题。请检查模型配置。"
              : {
                  disabled: "可在运行设置中启用自适应查询。",
                  direct: "保留原有约束，跳过模型改写。",
                  standard: "合并检索结果，按来源去重。",
                  step_back: "同时检索具体问题和背后的原理。",
                  hyde: "假设段落仅用于向量召回，引用来自库内原文。",
                }[strategy]}
          </span>
        </div>
      )}
      <details className="diagnostics">
        <summary>
          检索链路与诊断{" "}
          {retrievalDiagnostics &&
            " · " + retrievalDiagnostics.totalMs.toFixed(0) + " ms"}
        </summary>
        <div className="rag-pipeline" aria-label="RAG 检索链路">
          <div className="rag-pipeline-heading">
            <span>RAG 检索链路</span>
            <span>
              {retrievalDiagnostics
                ? `${retrievalDiagnostics.totalMs.toFixed(0)} ms`
                : "等待检索"}
            </span>
          </div>
          <ol>
            <li>
              <span className="rag-pipeline-index">01</span>
              <strong>查询理解</strong>
              <small>
                {retrievalDiagnostics
                  ? `${retrievalDiagnostics.queryRewriteMs.toFixed(0)} ms · ${retrievalDiagnostics.queryVariantCount} 路 Query`
                  : "改写与规范化"}
              </small>
            </li>
            <li>
              <span className="rag-pipeline-index">02</span>
              <strong>混合召回</strong>
              <small>
                {retrievalDiagnostics
                  ? `${retrievalDiagnostics.entityRetrievalEnabled ? `实体 ${retrievalDiagnostics.entityCandidates}（命中 ${retrievalDiagnostics.entityMatchedEntities}） · ` : ""}RRF ${retrievalDiagnostics.dualRouteFusedCandidates} · 词 ${retrievalDiagnostics.keywordCandidates} / 向 ${retrievalDiagnostics.semanticCandidates}${retrievalDiagnostics.graphMode !== "local" ? ` · 图谱 ${retrievalDiagnostics.graphMatchedEntities} 实体` : ""}${retrievalDiagnostics.matchedCommunities ? ` · 社区 ${retrievalDiagnostics.matchedCommunities} / 覆盖 ${retrievalDiagnostics.communityCoveredDocuments} 篇` : ""}`
                  : "关键词 + 向量 + RRF"}
              </small>
            </li>
            <li>
              <span className="rag-pipeline-index">03</span>
              <strong>相关性排序</strong>
              <small>
                {retrievalDiagnostics
                  ? retrievalDiagnostics.dynamicTopKEnabled
                    ? `${retrievalDiagnostics.rerankCandidates} → K${retrievalDiagnostics.dynamicTopKSelected}（最少 ${retrievalDiagnostics.dynamicTopKMinimum}，来源 ${retrievalDiagnostics.dynamicTopKSourceCoverage}，${dynamicTopKStopLabel(retrievalDiagnostics.dynamicTopKStopReason)}）`
                    : `${retrievalDiagnostics.rerankCandidates} → ${retrievalDiagnostics.finalCandidates}`
                  : "噪声过滤与重排"}
              </small>
            </li>
            <li>
              <span className="rag-pipeline-index">04</span>
              <strong>证据生成</strong>
              <small>
                {retrievalDiagnostics
                  ? `${retrievalDiagnostics.contextExpanded} 个上下文 · ${retrievalDiagnostics.hybridRetrievalMs.toFixed(0)} ms`
                  : "回答附带可追溯引用"}
              </small>
            </li>
          </ol>
        </div>
        <div className="rag-runtime-strip" aria-label="当前检索运行信号">
          <span
            className={
              retrievalDiagnostics ? "rag-signal active" : "rag-signal"
            }
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>Query</span>
            <strong>
              {retrievalDiagnostics
                ? `${retrievalDiagnostics.queryVariantCount} 路`
                : "待运行"}
            </strong>
          </span>
          <span
            className={
              retrievalDiagnostics ? "rag-signal active" : "rag-signal"
            }
          >
            <ListFilter size={13} aria-hidden="true" />
            <span>Hybrid</span>
            <strong>
              {retrievalDiagnostics
                ? `${retrievalDiagnostics.keywordCandidates + retrievalDiagnostics.semanticCandidates}`
                : "待运行"}
            </strong>
          </span>
          <span
            className={
              retrievalDiagnostics?.graphMode !== "local"
                ? "rag-signal active graph"
                : "rag-signal"
            }
          >
            <Network size={13} aria-hidden="true" />
            <span>Graph</span>
            <strong>
              {retrievalDiagnostics?.graphMode !== "local"
                ? `${retrievalDiagnostics?.matchedCommunities ?? 0} 社区`
                : "按需"}
            </strong>
          </span>
          <span
            className={
              retrievalDiagnostics ? "rag-signal active guard" : "rag-signal"
            }
          >
            <ShieldCheck size={13} aria-hidden="true" />
            <span>Grounding</span>
            <strong>
              {retrievalDiagnostics
                ? retrievalDiagnostics.answerabilityReason ===
                  "empty_candidates"
                  ? "拒答"
                  : "通过"
                : "待运行"}
            </strong>
          </span>
        </div>
        {retrievalDiagnostics && (
          <RetrievalGovernanceSummary diagnostics={retrievalDiagnostics} />
        )}
      </details>
      <Experiment />
      <AgentRuntimeTimeline events={runtimeEvents} run={runtimeRun} />
      <div className="result-toolbar">
        <div>
          <strong>{lastQuery ? `“${lastQuery}”` : "等待查询"}</strong>
          <span>
            {lastQuery
              ? `${resultCount} 条可用证据`
              : disabled
                ? "请先选择知识库"
                : "输入问题后按 Enter 检索"}
          </span>
        </div>
        {lastQuery && <span className="result-label">按相关度排序</span>}
      </div>
      <div className="evidence-results">
        {evidences.map((evidence, index) => (
          <button
            aria-pressed={selectedEvidence?.locator === evidence.locator}
            className={
              selectedEvidence?.locator === evidence.locator
                ? "evidence-row selected"
                : "evidence-row"
            }
            key={evidence.locator}
            onClick={() => onSelectEvidence(evidence)}
            type="button"
          >
            <span className="rank">{String(index + 1).padStart(2, "0")}</span>
            <span className="evidence-row-body">
              <span className="evidence-row-meta">
                <span>
                  {evidence.sourceType === "note" ? "笔记" : "文档块"}
                </span>
                <span>{evidence.score.toFixed(4)} 检索分</span>
                {evidence.governanceAvailability &&
                  evidence.governanceAvailability !== "available" && (
                    <span className="evidence-governance-state">
                      {evidenceGovernanceAvailabilityLabel(
                        evidence.governanceAvailability,
                      )}
                    </span>
                  )}
                {evidence.conflictState === "conflicted" && (
                  <span className="evidence-governance-state conflicted">
                    存在冲突
                  </span>
                )}
                {evidence.sourceTrustLevel === "unverified" && (
                  <span className="evidence-governance-state unverified">
                    未核验
                  </span>
                )}
              </span>
              <strong>{evidence.title}</strong>
              <span>{markdownToPlainText(evidence.content)}</span>
            </span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        ))}
        {lastQuery && evidences.length === 0 && (
          <p className="empty-copy search-empty">
            没有命中可作为证据的内容。请调整问题或补充资料。
          </p>
        )}
      </div>
    </section>
  );
}

function RetrievalGovernanceSummary({
  diagnostics,
}: {
  diagnostics: RetrievalDiagnostics;
}) {
  const entries = [
    diagnostics.governanceExcludedSuperseded > 0
      ? `已替代 ${diagnostics.governanceExcludedSuperseded}`
      : null,
    diagnostics.governanceExcludedFutureEffective > 0
      ? `未生效 ${diagnostics.governanceExcludedFutureEffective}`
      : null,
    diagnostics.governanceExpiredCandidates > 0
      ? `过期降权 ${diagnostics.governanceExpiredCandidates}`
      : null,
    diagnostics.governanceConflictedCandidates > 0
      ? `冲突降权 ${diagnostics.governanceConflictedCandidates}`
      : null,
    diagnostics.governanceTrustAdjustedCandidates > 0
      ? `可信度调整 ${diagnostics.governanceTrustAdjustedCandidates}`
      : null,
  ].filter((entry): entry is string => entry !== null);

  if (entries.length === 0) return null;
  return (
    <aside className="retrieval-governance-summary" aria-label="资料治理影响">
      <span>资料治理</span>
      <p>{entries.join(" · ")}</p>
    </aside>
  );
}

function evidenceGovernanceAvailabilityLabel(value: string) {
  const labels: Record<string, string> = {
    expired: "已过期",
  };
  return labels[value] ?? "受限资料";
}

function dynamicTopKStopLabel(reason: string) {
  const labels: Record<string, string> = {
    candidates_exhausted: "候选已用完",
    context_budget_reached: "达到上下文预算",
    maximum_candidates_reached: "达到候选上限",
    score_gap_reached: "分数断崖停止",
  };
  return labels[reason] ?? "自适应选择";
}

function AgentRuntimeTimeline({
  events,
  run,
}: {
  events: AgentRuntimeEvent[];
  run: AgentRuntimeRun | null;
}) {
  if (events.length === 0 && run === null) return null;
  return (
    <section
      className="agent-runtime-timeline"
      aria-label="Agent Runtime 运行轨迹"
    >
      <header>
        <div>
          <span className="eyebrow">Agent Runtime</span>
          <strong>{run ? `运行 ${run.state}` : "正在编排 RAG 工具"}</strong>
        </div>
        {run && <code>{run.currentNode}</code>}
      </header>
      <ol>
        {events.map((event, index) => (
          <li
            key={`${event.event}-${event.node ?? event.tool ?? index}-${index}`}
          >
            <span className="runtime-event-dot" />
            <div>
              <strong>{runtimeEventLabel(event)}</strong>
              <small>{runtimeEventDetail(event)}</small>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function runtimeEventLabel(event: AgentRuntimeEvent): string {
  if (event.event === "started") return "运行已创建";
  if (event.event === "resumed") return "从快照恢复";
  if (event.event === "node")
    return event.node === "route" ? "路由判断" : "进入节点";
  if (event.event === "tool_started") return "调用知识检索";
  if (event.event === "tool_completed") return "检索工具完成";
  if (event.event === "checkpoint") return "状态快照已保存";
  if (event.event === "finished") return "运行完成";
  return event.event;
}

function runtimeEventDetail(event: AgentRuntimeEvent): string {
  if (event.event === "tool_completed") {
    return `${event.resultCount ?? event.evidenceCount ?? 0} 条结果进入后续链路`;
  }
  if (event.event === "checkpoint") {
    return `第 ${event.sequence ?? 0} 个可恢复快照`;
  }
  if (event.node) return `节点：${event.node}`;
  if (event.tool) return `工具：${event.tool}`;
  return "已记录运行状态";
}
