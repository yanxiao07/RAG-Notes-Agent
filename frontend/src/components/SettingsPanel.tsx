import { Fragment, useState } from "react";
import type { FormEvent } from "react";
import { Check, Plus, Save, Settings, X } from "lucide-react";
import type {
  ExtensionCatalog,
  FeedbackEvaluationCase,
  FeedbackKnowledgeDraft,
  FeedbackTriage,
  KnowledgeTag,
  KnowledgeTagAssignment,
  ModelConnectionKind,
  ModelConnectionTest,
  RuntimeConfiguration,
  WorkspaceModelConfiguration,
} from "../api";
import { MarkdownContent } from "./MarkdownContent";
import { formatCompactDate } from "./dates";
export function SettingsPanel({
  configuration,
  connectionResults,
  extensionCatalog,
  modelConfiguration,
  isSavingConfiguration,
  isTestingConnection,
  isRebuilding,
  isRebuildingGraph,
  isRechunking,
  isLoadingTags,
  isLoadingFeedbackGovernance,
  isSavingTag,
  knowledgeBaseName,
  knowledgeTags,
  feedbackTriages,
  feedbackKnowledgeDrafts,
  feedbackEvaluationCases,
  onSaveConfiguration,
  onTestConnection,
  onArchiveTag,
  onCreateTag,
  onRebuildEmbeddings,
  onRebuildGraph,
  onRechunkDocuments,
  onReviewTagAssignment,
  onResolveFeedbackTriage,
  onCreateFeedbackKnowledgeDraft,
  onCreateFeedbackEvaluationCase,
  onReviewFeedbackKnowledgeDraft,
  onReviewFeedbackEvaluationCase,
  pendingTagAssignments,
  reviewingTagAssignmentId,
  processingFeedbackGovernanceId,
}: {
  configuration: RuntimeConfiguration | null;
  connectionResults: Record<ModelConnectionKind, ModelConnectionTest | null>;
  extensionCatalog: ExtensionCatalog | null;
  modelConfiguration: WorkspaceModelConfiguration | null;
  isSavingConfiguration: boolean;
  isTestingConnection: Record<ModelConnectionKind, boolean>;
  isRebuilding: boolean;
  isRebuildingGraph: boolean;
  isRechunking: boolean;
  isLoadingTags: boolean;
  isLoadingFeedbackGovernance: boolean;
  isSavingTag: boolean;
  knowledgeBaseName: string | null;
  knowledgeTags: KnowledgeTag[];
  feedbackTriages: FeedbackTriage[];
  feedbackKnowledgeDrafts: FeedbackKnowledgeDraft[];
  feedbackEvaluationCases: FeedbackEvaluationCase[];
  onSaveConfiguration: (event: FormEvent<HTMLFormElement>) => void;
  onTestConnection: (kind: ModelConnectionKind, form: HTMLFormElement) => void;
  onArchiveTag: (tag: KnowledgeTag) => void;
  onCreateTag: (event: FormEvent<HTMLFormElement>) => void;
  onRebuildEmbeddings: () => void;
  onRebuildGraph: () => void;
  onRechunkDocuments: () => void;
  onReviewTagAssignment: (
    assignment: KnowledgeTagAssignment,
    decision: "approved" | "rejected",
  ) => void;
  onResolveFeedbackTriage: (
    triage: FeedbackTriage,
    target: "knowledge_draft" | "evaluation_case" | "product_bug",
  ) => void;
  onCreateFeedbackKnowledgeDraft: (payload: {
    feedbackTriageId: string;
    title: string;
    content: string;
  }) => void;
  onCreateFeedbackEvaluationCase: (payload: {
    feedbackTriageId: string;
    query: string;
    expectedSourceTitles: string[];
    requiredKeywords: string[];
    limit: number;
  }) => void;
  onReviewFeedbackKnowledgeDraft: (
    draft: FeedbackKnowledgeDraft,
    decision: "approved" | "rejected",
  ) => void;
  onReviewFeedbackEvaluationCase: (
    evaluationCase: FeedbackEvaluationCase,
    decision: "approved" | "rejected",
  ) => void;
  pendingTagAssignments: KnowledgeTagAssignment[];
  reviewingTagAssignmentId: string | null;
  processingFeedbackGovernanceId: string | null;
}) {
  const [rankChoice, setRankChoice] = useState<string>();
  const rankProvider = rankChoice ?? modelConfiguration?.rerankerProvider;
  const localRank = rankProvider === "local_cross_encoder";
  const [embeddingChoice, setEmbeddingChoice] = useState<string>();
  const provider = embeddingChoice ?? modelConfiguration?.embeddingProvider;
  const localBge = provider === "local_bge";
  if (!configuration || !modelConfiguration) {
    return <section className="settings-panel">正在读取运行配置...</section>;
  }
  return (
    <section className="settings-panel" aria-label="运行设置">
      <div className="settings-heading">
        <div>
          <p className="eyebrow">
            <Settings size={14} aria-hidden="true" />
            Runtime configuration
          </p>
          <h2>运行设置</h2>
          <p>
            模型密钥由服务端环境变量或密钥管理系统托管，不会在浏览器中暴露。
          </p>
        </div>
        <span
          className={
            configuration.productionReady
              ? "runtime-state ready"
              : "runtime-state local"
          }
        >
          {configuration.productionReady ? "生产就绪" : "本地开发"}
        </span>
      </div>
      <div className="settings-grid">
        <RuntimeCard label="问答模型" status={configuration.llm} />
        <RuntimeCard label="语义嵌入" status={configuration.embedding} />
      </div>
      <form className="model-settings-form" onSubmit={onSaveConfiguration}>
        <div className="model-settings-heading">
          <div>
            <h3>模型连接</h3>
            <p>密钥只在提交时发送，保存后不会再次显示。</p>
          </div>
          <button
            className="primary-command"
            disabled={isSavingConfiguration}
            title="保存模型配置"
            type="submit"
          >
            <Save size={16} />
            {isSavingConfiguration ? "保存中" : "保存配置"}
          </button>
        </div>
        <div className="model-settings-grid">
          <section className="model-config-group" aria-label="问答模型配置">
            <h4>问答模型</h4>
            <label>
              Provider
              <select
                defaultValue={modelConfiguration.llmProvider}
                name="llmProvider"
              >
                <option value="openai_compatible">OpenAI Compatible</option>
                <option value="evidence_synthesis">本地证据摘要</option>
              </select>
            </label>
            <label>
              模型
              <input
                defaultValue={modelConfiguration.llmModel}
                name="llmModel"
              />
            </label>
            <label>
              网关地址
              <input
                defaultValue={modelConfiguration.llmBaseUrl}
                name="llmBaseUrl"
                type="url"
              />
            </label>
            <label>
              API Key
              <input
                autoComplete="new-password"
                name="llmApiKey"
                placeholder={
                  modelConfiguration.hasLlmApiKey
                    ? "已配置，留空保持不变"
                    : "输入密钥"
                }
                type="password"
              />
            </label>
            {modelConfiguration.hasLlmApiKey && (
              <label className="model-secret-control">
                <input name="clearLlmApiKey" type="checkbox" />
                移除已保存的 Key
              </label>
            )}
            <label className="model-secret-control">
              <input
                defaultChecked={modelConfiguration.useQueryRewrite}
                name="useQueryRewrite"
                type="checkbox"
              />
              启用自适应查询改写（Step-back / HyDE）
            </label>
            <label className="model-secret-control">
              <input
                defaultChecked={modelConfiguration.useQueryRouter}
                name="useQueryRouter"
                type="checkbox"
              />
              启用智能路由（LLM Router）
            </label>
            <ConnectionTestAction
              isTesting={isTestingConnection.llm}
              kind="llm"
              onTestConnection={onTestConnection}
              result={connectionResults.llm}
            />
          </section>
          <section className="model-config-group" aria-label="语义嵌入配置">
            <h4>语义嵌入</h4>
            <label>
              Provider
              <select
                value={provider}
                onChange={(event) => setEmbeddingChoice(event.target.value)}
                name="embeddingProvider"
              >
                <option value="openai_compatible">OpenAI Compatible</option>
                <option value="local_bge">本地 BGE 中文 · CPU</option>
                <option value="hashing">本地 Hashing</option>
              </select>
            </label>
            <Fragment key={provider}>
              {localBge ? (
                <>
                  <label>
                    模型
                    <input
                      name="embeddingModel"
                      value="bge-small-zh-v1.5"
                      readOnly
                    />
                  </label>
                  <label>
                    向量维度
                    <input name="embeddingDimensions" value="512" readOnly />
                  </label>
                  <input
                    type="hidden"
                    name="embeddingBaseUrl"
                    value={modelConfiguration.embeddingBaseUrl}
                  />
                  <p>
                    向量在后端本机计算，无需密钥。切换模型后需逐库重建索引。问答模型仍使用各自配置。
                  </p>
                </>
              ) : (
                <>
                  <label>
                    模型
                    <input
                      defaultValue={
                        provider === modelConfiguration.embeddingProvider
                          ? modelConfiguration.embeddingModel
                          : provider === "hashing"
                            ? "hashing-256"
                            : ""
                      }
                      name="embeddingModel"
                    />
                  </label>
                  <label>
                    网关地址
                    <input
                      defaultValue={modelConfiguration.embeddingBaseUrl}
                      name="embeddingBaseUrl"
                      type="url"
                    />
                  </label>
                  <label>
                    API Key
                    <input
                      autoComplete="new-password"
                      name="embeddingApiKey"
                      placeholder={
                        modelConfiguration.hasEmbeddingApiKey
                          ? "已配置，留空保持不变"
                          : "输入密钥"
                      }
                      type="password"
                    />
                  </label>
                  {modelConfiguration.hasEmbeddingApiKey && (
                    <label className="model-secret-control">
                      <input name="clearEmbeddingApiKey" type="checkbox" />
                      移除已保存的 Key
                    </label>
                  )}
                  <label>
                    向量维度
                    <input
                      defaultValue={
                        provider === modelConfiguration.embeddingProvider
                          ? modelConfiguration.embeddingDimensions
                          : provider === "hashing"
                            ? 256
                            : ""
                      }
                      required
                      min="8"
                      name="embeddingDimensions"
                      type="number"
                    />
                  </label>
                </>
              )}
            </Fragment>
            <ConnectionTestAction
              isTesting={isTestingConnection.embedding}
              kind="embedding"
              onTestConnection={onTestConnection}
              result={
                connectionResults.embedding?.provider === provider
                  ? connectionResults.embedding
                  : null
              }
            />
          </section>
          <section className="model-config-group" aria-label="候选重排配置">
            <h4>候选重排</h4>{" "}
            <label className="model-secret-control">
              <input
                defaultChecked={modelConfiguration.useReranker}
                name="useReranker"
                type="checkbox"
              />
              启用候选重排
            </label>
            <label>
              Provider
              <select
                value={rankProvider}
                onChange={(e) => setRankChoice(e.target.value)}
                name="rerankerProvider"
              >
                <option value="local_cross_encoder">
                  本地 CrossEncoder · BGE
                </option>
                <option value="rule">本地规则回退</option>
                <option value="dashscope_compatible">
                  DashScope Compatible
                </option>
              </select>
            </label>
            {localRank ? (
              <>
                <input
                  type="hidden"
                  name="rerankerModel"
                  value="bge-reranker-base"
                />
                <input
                  type="hidden"
                  name="rerankerBaseUrl"
                  value={modelConfiguration.rerankerBaseUrl}
                />
                <p>
                  使用本机 bge-reranker-base
                  对候选逐条打分。首次加载较慢，建议先测试推理再启用。失败时改用规则排序。
                </p>
              </>
            ) : (
              <>
                {" "}
                <label>
                  模型
                  <input
                    defaultValue={
                      modelConfiguration.rerankerProvider ===
                      "local_cross_encoder"
                        ? ""
                        : modelConfiguration.rerankerModel
                    }
                    name="rerankerModel"
                  />
                </label>
                <label>
                  网关地址
                  <input
                    defaultValue={modelConfiguration.rerankerBaseUrl}
                    name="rerankerBaseUrl"
                    type="url"
                  />
                </label>
                <label>
                  API Key
                  <input
                    autoComplete="new-password"
                    name="rerankerApiKey"
                    placeholder={
                      modelConfiguration.hasRerankerApiKey
                        ? "已配置，留空保持不变"
                        : "输入密钥"
                    }
                    type="password"
                  />
                </label>
                {modelConfiguration.hasRerankerApiKey && (
                  <label className="model-secret-control">
                    <input name="clearRerankerApiKey" type="checkbox" />
                    移除已保存的 Key
                  </label>
                )}
              </>
            )}
            <ConnectionTestAction
              isTesting={isTestingConnection.reranker}
              kind="reranker"
              onTestConnection={onTestConnection}
              result={
                connectionResults.reranker?.provider === rankProvider
                  ? connectionResults.reranker
                  : null
              }
            />
          </section>
        </div>
      </form>
      {!modelConfiguration.canSaveSecrets && (
        <p className="settings-security-warning">
          当前服务未配置密钥加密主密钥，API Key
          只能用于临时连通性测试，不能持久化保存。
        </p>
      )}
      <ExtensionCatalogPanel catalog={extensionCatalog} />
      <div className="settings-actions">
        <div>
          <strong>重建当前知识库索引</strong>
          <span>{knowledgeBaseName ?? "选择知识库后可执行"}</span>
        </div>
        <div className="settings-index-actions">
          <button
            className="secondary-command"
            disabled={!knowledgeBaseName || isRechunking}
            onClick={onRechunkDocuments}
            type="button"
          >
            {isRechunking ? "正在重建切分" : "重建切分与索引"}
          </button>
          <button
            className="secondary-command"
            disabled={!knowledgeBaseName || isRebuilding || isRechunking}
            onClick={onRebuildEmbeddings}
            type="button"
          >
            {isRebuilding ? "正在重建" : "仅重建 Embedding"}
          </button>
          <button
            className="secondary-command"
            disabled={
              !knowledgeBaseName ||
              isRebuildingGraph ||
              isRebuilding ||
              isRechunking
            }
            onClick={onRebuildGraph}
            type="button"
          >
            {isRebuildingGraph ? "正在重建图谱" : "重建实体与社区图谱"}
          </button>
        </div>
      </div>
      <TagGovernancePanel
        isLoading={isLoadingTags}
        isSaving={isSavingTag}
        knowledgeBaseName={knowledgeBaseName}
        onArchiveTag={onArchiveTag}
        onCreateTag={onCreateTag}
        onReview={onReviewTagAssignment}
        pendingAssignments={pendingTagAssignments}
        reviewingAssignmentId={reviewingTagAssignmentId}
        tags={knowledgeTags}
      />
      <FeedbackGovernancePanel
        evaluationCases={feedbackEvaluationCases}
        isLoading={isLoadingFeedbackGovernance}
        knowledgeDrafts={feedbackKnowledgeDrafts}
        onCreateEvaluationCase={onCreateFeedbackEvaluationCase}
        onCreateKnowledgeDraft={onCreateFeedbackKnowledgeDraft}
        onResolveTriage={onResolveFeedbackTriage}
        onReviewEvaluationCase={onReviewFeedbackEvaluationCase}
        onReviewKnowledgeDraft={onReviewFeedbackKnowledgeDraft}
        processingId={processingFeedbackGovernanceId}
        triages={feedbackTriages}
      />
      {configuration.warnings.length > 0 && (
        <ul className="runtime-warnings">
          {configuration.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExtensionCatalogPanel({
  catalog,
}: {
  catalog: ExtensionCatalog | null;
}) {
  if (!catalog) {
    return (
      <section className="extension-catalog" aria-label="已部署扩展">
        <p className="extension-catalog-loading">正在读取已部署扩展...</p>
      </section>
    );
  }

  const groups: Array<{
    label: string;
    description: string;
    items: ExtensionCatalog["parsers"];
  }> = [
    {
      label: "解析器",
      description: "决定不同来源如何转为可检索文本",
      items: catalog.parsers,
    },
    {
      label: "切分器",
      description: "导入时可选择，选择结果会写入任务配置快照",
      items: catalog.chunkers,
    },
  ];

  return (
    <section className="extension-catalog" aria-label="已部署扩展">
      <div className="extension-catalog-heading">
        <div>
          <h3>已部署扩展</h3>
          <p>
            扩展由部署方发布和审核；此处仅展示已启用能力，不支持在线安装或执行第三方代码。
          </p>
        </div>
        <span className="extension-catalog-count">
          {catalog.parsers.length + catalog.chunkers.length} 项
        </span>
      </div>
      <div className="extension-catalog-grid">
        {groups.map((group) => (
          <div className="extension-catalog-group" key={group.label}>
            <div className="extension-catalog-group-heading">
              <strong>{group.label}</strong>
              <span>{group.description}</span>
            </div>
            {group.items.length > 0 ? (
              <ul className="extension-list">
                {group.items.map((item) => (
                  <li
                    className="extension-row"
                    key={`${item.kind}-${item.name}`}
                  >
                    <div>
                      <strong>{item.name}</strong>
                      <span>v{item.version}</span>
                    </div>
                    <p>{item.sourceTypes.join(", ") || "通用"}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="extension-catalog-empty">
                当前没有已启用的{group.label}。
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function TagGovernancePanel({
  isLoading,
  isSaving,
  knowledgeBaseName,
  onArchiveTag,
  onCreateTag,
  onReview,
  pendingAssignments,
  reviewingAssignmentId,
  tags,
}: {
  isLoading: boolean;
  isSaving: boolean;
  knowledgeBaseName: string | null;
  onArchiveTag: (tag: KnowledgeTag) => void;
  onCreateTag: (event: FormEvent<HTMLFormElement>) => void;
  onReview: (
    assignment: KnowledgeTagAssignment,
    decision: "approved" | "rejected",
  ) => void;
  pendingAssignments: KnowledgeTagAssignment[];
  reviewingAssignmentId: string | null;
  tags: KnowledgeTag[];
}) {
  return (
    <section className="tag-governance-panel" aria-label="知识库标签治理">
      <div className="tag-governance-heading">
        <div>
          <h3>知识库标签治理</h3>
          <p>仅批准的标签可作为定向召回补充，通用检索始终保留。</p>
        </div>
        <span className="tag-governance-count">{tags.length} 个词条</span>
      </div>
      <form className="tag-create-form" onSubmit={onCreateTag}>
        <input
          aria-label="标签名称"
          disabled={!knowledgeBaseName || isSaving}
          maxLength={120}
          name="tagName"
          placeholder="添加受控标签"
          required
        />
        <input
          aria-label="标签说明"
          disabled={!knowledgeBaseName || isSaving}
          maxLength={500}
          name="tagDescription"
          placeholder="可选说明"
        />
        <button
          className="secondary-command"
          disabled={!knowledgeBaseName || isSaving}
          type="submit"
        >
          <Plus size={15} />
          添加
        </button>
      </form>
      {isLoading ? (
        <p className="tag-governance-empty">正在读取标签治理数据...</p>
      ) : (
        <>
          <div className="tag-token-list" aria-label="受控标签列表">
            {tags.length > 0 ? (
              tags.map((tag) => (
                <span className="tag-token" key={tag.id}>
                  <span title={tag.description ?? tag.name}>{tag.name}</span>
                  <button
                    aria-label={`归档标签 ${tag.name}`}
                    className="tag-token-remove"
                    disabled={isSaving}
                    onClick={() => onArchiveTag(tag)}
                    title="归档标签"
                    type="button"
                  >
                    <X size={13} />
                  </button>
                </span>
              ))
            ) : (
              <p className="tag-governance-empty">
                当前知识库尚未建立受控标签。
              </p>
            )}
          </div>
          <div className="tag-review-heading">
            <strong>待审核建议</strong>
            <span>{pendingAssignments.length} 条</span>
          </div>
          <div className="tag-review-list">
            {pendingAssignments.length > 0 ? (
              pendingAssignments.map((assignment) => {
                const isReviewing = reviewingAssignmentId === assignment.id;
                return (
                  <div className="tag-review-item" key={assignment.id}>
                    <div>
                      <strong>{assignment.tagName}</strong>
                      <span>
                        {assignment.assetType === "document" ? "文档" : "笔记"}{" "}
                        ·{" "}
                        {assignment.source === "rule_match"
                          ? "规则建议"
                          : "手动建议"}
                      </span>
                    </div>
                    <div className="tag-review-actions">
                      <button
                        aria-label={`批准 ${assignment.tagName}`}
                        className="icon-button approve"
                        disabled={isReviewing}
                        onClick={() => onReview(assignment, "approved")}
                        title="批准"
                        type="button"
                      >
                        <Check size={15} />
                      </button>
                      <button
                        aria-label={`拒绝 ${assignment.tagName}`}
                        className="icon-button subtle"
                        disabled={isReviewing}
                        onClick={() => onReview(assignment, "rejected")}
                        title="拒绝"
                        type="button"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="tag-governance-empty">没有待审核的标签建议。</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function FeedbackGovernancePanel({
  evaluationCases,
  isLoading,
  knowledgeDrafts,
  onCreateEvaluationCase,
  onCreateKnowledgeDraft,
  onResolveTriage,
  onReviewEvaluationCase,
  onReviewKnowledgeDraft,
  processingId,
  triages,
}: {
  evaluationCases: FeedbackEvaluationCase[];
  isLoading: boolean;
  knowledgeDrafts: FeedbackKnowledgeDraft[];
  onCreateEvaluationCase: (payload: {
    feedbackTriageId: string;
    query: string;
    expectedSourceTitles: string[];
    requiredKeywords: string[];
    limit: number;
  }) => void;
  onCreateKnowledgeDraft: (payload: {
    feedbackTriageId: string;
    title: string;
    content: string;
  }) => void;
  onResolveTriage: (
    triage: FeedbackTriage,
    target: "knowledge_draft" | "evaluation_case" | "product_bug",
  ) => void;
  onReviewEvaluationCase: (
    evaluationCase: FeedbackEvaluationCase,
    decision: "approved" | "rejected",
  ) => void;
  onReviewKnowledgeDraft: (
    draft: FeedbackKnowledgeDraft,
    decision: "approved" | "rejected",
  ) => void;
  processingId: string | null;
  triages: FeedbackTriage[];
}) {
  const actionableTriages = triages.filter(
    (triage) =>
      triage.state === "open" ||
      (triage.state === "resolved" &&
        triage.resolutionTarget !== "product_bug" &&
        !knowledgeDrafts.some(
          (draft) => draft.feedbackTriageId === triage.id,
        ) &&
        !evaluationCases.some(
          (evaluationCase) => evaluationCase.feedbackTriageId === triage.id,
        )),
  );
  const pendingDrafts = knowledgeDrafts.filter(
    (draft) => draft.state === "pending",
  );
  const pendingCases = evaluationCases.filter(
    (evaluationCase) => evaluationCase.state === "pending",
  );

  return (
    <section
      className="feedback-governance-panel"
      aria-label="回答反馈质量治理"
    >
      <div className="feedback-governance-heading">
        <div>
          <h3>回答反馈质量治理</h3>
          <p>
            仅展示分类与审核状态；原问题、回答正文和提示词不会进入治理队列。
          </p>
        </div>
        <span className="tag-governance-count">
          {actionableTriages.length} 待处理
        </span>
      </div>
      {isLoading ? (
        <p className="tag-governance-empty">正在读取反馈治理数据...</p>
      ) : (
        <>
          <div className="feedback-triage-list">
            {actionableTriages.length > 0 ? (
              actionableTriages.map((triage) => {
                const isProcessing = processingId === triage.id;
                return (
                  <article className="feedback-triage-item" key={triage.id}>
                    <div className="feedback-triage-meta">
                      <strong>{formatFeedbackCategory(triage.category)}</strong>
                      <span>{formatCompactDate(triage.createdAt)}</span>
                    </div>
                    {triage.state === "open" ? (
                      <div className="feedback-target-actions">
                        <button
                          className="secondary-command"
                          disabled={isProcessing}
                          onClick={() =>
                            onResolveTriage(triage, "knowledge_draft")
                          }
                          type="button"
                        >
                          知识草稿
                        </button>
                        <button
                          className="secondary-command"
                          disabled={isProcessing}
                          onClick={() =>
                            onResolveTriage(triage, "evaluation_case")
                          }
                          type="button"
                        >
                          回归评测
                        </button>
                        <button
                          className="secondary-command"
                          disabled={isProcessing}
                          onClick={() => onResolveTriage(triage, "product_bug")}
                          type="button"
                        >
                          产品缺陷
                        </button>
                      </div>
                    ) : triage.resolutionTarget === "knowledge_draft" ? (
                      <FeedbackKnowledgeDraftForm
                        disabled={isProcessing}
                        onSubmit={onCreateKnowledgeDraft}
                        triageId={triage.id}
                      />
                    ) : (
                      <FeedbackEvaluationCaseForm
                        disabled={isProcessing}
                        onSubmit={onCreateEvaluationCase}
                        triageId={triage.id}
                      />
                    )}
                  </article>
                );
              })
            ) : (
              <p className="tag-governance-empty">没有需要创建草稿的分诊项。</p>
            )}
          </div>
          <div className="feedback-review-heading">
            <strong>待审核知识草稿</strong>
            <span>{pendingDrafts.length} 条</span>
          </div>
          <div className="feedback-review-list">
            {pendingDrafts.length > 0 ? (
              pendingDrafts.map((draft) => (
                <details className="feedback-review-item" key={draft.id}>
                  <summary>
                    <span>{draft.title}</span>
                    <span>待审核</span>
                  </summary>
                  <div className="feedback-draft-preview">
                    <MarkdownContent content={draft.content} />
                  </div>
                  <ReviewActions
                    disabled={processingId === draft.id}
                    onReview={(decision) =>
                      onReviewKnowledgeDraft(draft, decision)
                    }
                  />
                </details>
              ))
            ) : (
              <p className="tag-governance-empty">没有待审核知识草稿。</p>
            )}
          </div>
          <div className="feedback-review-heading">
            <strong>待审核回归评测</strong>
            <span>{pendingCases.length} 条</span>
          </div>
          <div className="feedback-review-list">
            {pendingCases.length > 0 ? (
              pendingCases.map((evaluationCase) => (
                <details
                  className="feedback-review-item"
                  key={evaluationCase.id}
                >
                  <summary>
                    <span>评测用例</span>
                    <span>待审核</span>
                  </summary>
                  <dl className="feedback-case-preview">
                    <dt>问题</dt>
                    <dd>{evaluationCase.query}</dd>
                    <dt>预期来源</dt>
                    <dd>{evaluationCase.expectedSourceTitles.join("、")}</dd>
                    <dt>必备关键词</dt>
                    <dd>
                      {evaluationCase.requiredKeywords.join("、") || "未设置"}
                    </dd>
                  </dl>
                  <ReviewActions
                    disabled={processingId === evaluationCase.id}
                    onReview={(decision) =>
                      onReviewEvaluationCase(evaluationCase, decision)
                    }
                  />
                </details>
              ))
            ) : (
              <p className="tag-governance-empty">没有待审核回归评测用例。</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function FeedbackKnowledgeDraftForm({
  disabled,
  onSubmit,
  triageId,
}: {
  disabled: boolean;
  onSubmit: (payload: {
    feedbackTriageId: string;
    title: string;
    content: string;
  }) => void;
  triageId: string;
}) {
  return (
    <form
      className="feedback-draft-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const title = String(form.get("feedbackDraftTitle") ?? "").trim();
        const content = String(form.get("feedbackDraftContent") ?? "").trim();
        if (title && content)
          onSubmit({ feedbackTriageId: triageId, title, content });
      }}
    >
      <input
        aria-label="知识草稿标题"
        disabled={disabled}
        maxLength={240}
        name="feedbackDraftTitle"
        placeholder="知识草稿标题"
        required
      />
      <textarea
        aria-label="知识草稿正文"
        disabled={disabled}
        maxLength={100000}
        name="feedbackDraftContent"
        placeholder="仅录入经人工复核的知识内容"
        required
      />
      <button className="primary-command" disabled={disabled} type="submit">
        创建待审核草稿
      </button>
    </form>
  );
}

function FeedbackEvaluationCaseForm({
  disabled,
  onSubmit,
  triageId,
}: {
  disabled: boolean;
  onSubmit: (payload: {
    feedbackTriageId: string;
    query: string;
    expectedSourceTitles: string[];
    requiredKeywords: string[];
    limit: number;
  }) => void;
  triageId: string;
}) {
  return (
    <form
      className="feedback-draft-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const query = String(form.get("feedbackCaseQuery") ?? "").trim();
        const expectedSourceTitles = splitFeedbackValues(
          String(form.get("feedbackCaseSources") ?? ""),
        );
        if (!query || expectedSourceTitles.length === 0) return;
        onSubmit({
          feedbackTriageId: triageId,
          query,
          expectedSourceTitles,
          requiredKeywords: splitFeedbackValues(
            String(form.get("feedbackCaseKeywords") ?? ""),
          ),
          limit: Number(form.get("feedbackCaseLimit") ?? 5),
        });
      }}
    >
      <input
        aria-label="回归评测问题"
        disabled={disabled}
        maxLength={2000}
        name="feedbackCaseQuery"
        placeholder="复现问题"
        required
      />
      <input
        aria-label="预期来源标题"
        disabled={disabled}
        name="feedbackCaseSources"
        placeholder="预期来源标题，多个用逗号分隔"
        required
      />
      <input
        aria-label="必备关键词"
        disabled={disabled}
        name="feedbackCaseKeywords"
        placeholder="可选关键词，多个用逗号分隔"
      />
      <label className="feedback-limit-field">
        Top K
        <input
          defaultValue={5}
          disabled={disabled}
          max={20}
          min={1}
          name="feedbackCaseLimit"
          type="number"
        />
      </label>
      <button className="primary-command" disabled={disabled} type="submit">
        创建待审核用例
      </button>
    </form>
  );
}

function ReviewActions({
  disabled,
  onReview,
}: {
  disabled: boolean;
  onReview: (decision: "approved" | "rejected") => void;
}) {
  return (
    <div className="feedback-review-actions">
      <button
        className="secondary-command"
        disabled={disabled}
        onClick={() => onReview("approved")}
        type="button"
      >
        <Check size={15} />
        批准
      </button>
      <button
        className="secondary-command"
        disabled={disabled}
        onClick={() => onReview("rejected")}
        type="button"
      >
        <X size={15} />
        拒绝
      </button>
    </div>
  );
}

function splitFeedbackValues(value: string) {
  return value
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatFeedbackCategory(category: string) {
  const labels: Record<string, string> = {
    generation_grounding: "回答可信度",
    knowledge_stale_or_conflict: "知识时效与冲突",
    product_or_bug: "产品或缺陷",
    rerank_error: "证据相关性",
    retrieval_miss: "检索缺失",
  };
  return labels[category] ?? "待复核反馈";
}

function ConnectionTestAction({
  isTesting,
  kind,
  onTestConnection,
  result,
}: {
  isTesting: boolean;
  kind: ModelConnectionKind;
  onTestConnection: (kind: ModelConnectionKind, form: HTMLFormElement) => void;
  result: ModelConnectionTest | null;
}) {
  const labelByKind: Record<ModelConnectionKind, string> = {
    llm: "测试 LLM 连通性",
    embedding: "测试 Embedding 连通性",
    reranker: "测试 Reranker 连通性",
  };
  const label = labelByKind[kind];
  return (
    <div className="connection-test-action">
      <button
        className="secondary-command"
        disabled={isTesting}
        onClick={(event) => {
          const form = event.currentTarget.form;
          if (form) onTestConnection(kind, form);
        }}
        type="button"
      >
        {isTesting ? "测试中" : label}
      </button>
      {result && (
        <span className="connection-test-result" role="status">
          {result.message}
          {result.latencyMs > 0 ? ` ${result.latencyMs} ms` : ""}
        </span>
      )}
    </div>
  );
}

function RuntimeCard({
  label,
  status,
}: {
  label: string;
  status: RuntimeConfiguration["llm"];
}) {
  return (
    <dl className="runtime-card">
      <dt>{label}</dt>
      <dd>{status.provider}</dd>
      <dt>模型</dt>
      <dd>{status.model}</dd>
      <dt>状态</dt>
      <dd>{status.configured ? "已配置" : "待配置"}</dd>
    </dl>
  );
}
