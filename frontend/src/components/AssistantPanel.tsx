import { AnswerDocument, downloadMarkdown } from "./AnswerDocument";
import { Square, GitBranch, RotateCcw, PenLine, BookOpen } from "lucide-react";
import type { Conversation } from "../api";
import { Notebook } from "./Notebook";
import { ChatPicker } from "./ChatPicker";
import { api } from "../api";
import { StudyAssistant } from "./StudyAssistant";
import { CoverageReport } from "./CoverageReport";
import { useState, useRef, useEffect } from "react";
import type { FormEvent } from "react";
import {
  ArrowUp,
  Paperclip,
  LibraryBig,
  Copy,
  ThumbsDown,
  ThumbsUp,
  BookOpenText,
  ChevronDown,
} from "lucide-react";
import type {
  AnswerFeedback,
  AnswerTrace,
  Citation,
  ConversationMessage,
  FeedbackReason,
  FeedbackSentiment,
} from "../api";
import { MarkdownContent } from "./MarkdownContent";

function focusQuote(citation: Citation, claim: string) {
  const quotes = citation.quotes?.filter((q) =>
    claim.trim().endsWith(q.replace(/\[(\d+)\]/g, "［$1］")),
  );
  return quotes?.length === 1 ? { ...citation, quotes } : citation;
}

type AssistantPanelProps = {
  practice: string;
  consumePractice: () => void;
  onNotesChanged: () => void;
  studyKey: string;
  libraryId: string;
  answerTraces: Record<string, AnswerTrace[]>;
  feedbackByMessage: Record<string, AnswerFeedback>;
  onUpload: () => void;
  onCreate: () => void;
  sourceCount: number;
  disabled: boolean;
  explainRetrieval: boolean;
  isAnswering: boolean;
  messages: ConversationMessage[];
  onStop: () => void;
  stopping: boolean;
  onBranch: (index: number) => void;
  onResend: (form: HTMLFormElement, index: number, text: string) => void;
  conversations: Conversation[];
  onSwitch: (id: string) => void;
  onAsk: (event: FormEvent<HTMLFormElement>) => void;
  onExplainRetrievalChange: (enabled: boolean) => void;
  onFeedback: (
    messageId: string,
    sentiment: FeedbackSentiment,
    reasonCode?: FeedbackReason,
  ) => void;
  onSelectCitation: (citation: Citation) => void;
  selectedConversationId: string | null;
  submittingFeedbackId: string | null;
};

export function AssistantPanel({
  practice,
  consumePractice,
  onNotesChanged,
  studyKey,
  libraryId,
  answerTraces,
  feedbackByMessage,
  onUpload,
  onCreate,
  sourceCount,
  disabled,
  explainRetrieval,
  isAnswering,
  messages,
  onStop,
  stopping,
  onBranch,
  onResend,
  conversations,
  onSwitch,
  onAsk,
  onExplainRetrievalChange,
  onFeedback,
  onSelectCitation,
  selectedConversationId,
  submittingFeedbackId,
}: AssistantPanelProps) {
  const [editing, setEditing] = useState<{ id: string; text: string }>();
  const [doc, showDoc] = useState<ConversationMessage>();
  const current = conversations.find((c) => c.id === selectedConversationId);
  const versions = current
    ? conversations.filter(
        (c) =>
          c.id !== current.id &&
          (c.id === current.parentId ||
            c.parentId === current.id ||
            (!!current.parentId && c.parentId === current.parentId)),
      )
    : [];
  useEffect(() => {
    setEditing(undefined);
    showDoc(undefined);
  }, [selectedConversationId]);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const empty = !messages.length;
  const [turns, setTurns] = useState("3");
  const [source, setSource] = useState("auto");
  const chat = source !== "library";
  useEffect(() => {
    if (practice) {
      input.current?.focus();
      consumePractice();
    }
  }, [practice]);
  const [capabilities, setCapabilities] = useState({
    model: "",
    efforts: [] as string[],
    effort: "auto",
  });
  useEffect(() => {
    let version = 0;
    function refresh() {
      const current = ++version;
      api
        .assistantOptions()
        .then((r) => {
          if (version !== current || !Array.isArray(r.efforts)) return;
          setCapabilities((old) => ({
            model: r.model,
            efforts: r.efforts,
            effort:
              old.model === r.model && r.efforts.includes(old.effort)
                ? old.effort
                : "auto",
          }));
        })
        .catch(() => {
          if (version === current)
            setCapabilities({ model: "", efforts: [], effort: "auto" });
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      version++;
      window.removeEventListener("focus", refresh);
    };
  }, [isAnswering]);
  const lastUser = messages.findLast((m) => m.role === "user")?.content ?? "";
  const suggestion =
    lastUser.match(
      /(?:^|[。！？\n])((?:请记住|以后请|今后请|我喜欢|我更喜欢|我希望你)[^。！？\n]{3,160})(?:[。！？\n]|$)/,
    )?.[1] ?? "";

  const total = messages.reduce(
    (sum, m) => sum + (m.usage?.totalTokens ?? 0),
    0,
  );

  useEffect(() => {
    follow.current = true;
  }, [selectedConversationId]);
  useEffect(() => {
    const el = thread.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const prompts =
    source === "auto"
      ? ["根据课件梳理重点", "生成交互图表", "制定复习计划"]
      : chat
        ? ["生成交互图表", "对比两种方案", "分步讲解并出一道自测题"]
        : ["梳理核心概念", "对比不同资料的说法", "列出需要核实的细节"];
  return (
    <div className={doc ? "chat-layout with-paper" : "chat-layout"}>
      <section
        className={"dialogue " + (empty ? "welcome" : "")}
        aria-label="问答助手"
      >
        {empty ? (
          <div className="intro">
            <img alt="" src="/pages.svg" />
            <h1>
              {disabled
                ? "创建你的第一个知识库"
                : chat
                  ? "今天想学什么？"
                  : sourceCount
                    ? "想从资料里了解什么？"
                    : "从一份资料开始"}
            </h1>
            <p>
              {disabled
                ? "把课程文档和笔记放在一起，提问时就能回查原文。"
                : chat
                  ? source === "auto"
                    ? "提到讲义、笔记或课程要求时查询资料，其他问题直接回答。"
                    : "不检索资料。模型可使用当前对话历史与已启用的偏好。"
                  : sourceCount
                    ? "当前库有 " +
                      sourceCount +
                      " 份资料与笔记，回答将标注引用出处。"
                    : "导入课程讲义或新建笔记，让每个回答都有据可查。"}
            </p>
            {disabled && (
              <button onClick={onCreate}>
                <LibraryBig size={17} />
                创建知识库
              </button>
            )}
          </div>
        ) : (
          <div
            className="stream"
            ref={thread}
            aria-live="polite"
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.clientHeight - el.scrollTop < 60;
            }}
          >
            {current && versions.length > 0 && (
              <nav className="version-bar" aria-label="对话版本">
                <GitBranch size={16} />
                <select
                  aria-label="切换对话版本"
                  disabled={isAnswering}
                  value={current.id}
                  onChange={(e) => onSwitch(e.target.value)}
                >
                  {[current, ...versions].map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId
                        ? "第 " + c.forkTurn + " 轮分支 · "
                        : "原会话 · "}
                      {c.title} · {c.id.slice(0, 5)}
                    </option>
                  ))}
                </select>
              </nav>
            )}
            {messages.map((message, index) => (
              <article
                className={
                  message.role === "user"
                    ? "chat-message user"
                    : "chat-message assistant"
                }
                id={"turn-" + message.id}
                key={message.id}
              >
                <div className="byline">
                  {message.role === "assistant" && (
                    <>
                      <img alt="" width="25" src="/favicon.svg" />
                      RAG Notes
                    </>
                  )}
                  {message.role === "assistant" && message.providerName && (
                    <span>
                      {message.answerSource === "library"
                        ? "资料库"
                        : message.planSteps?.length
                          ? "模型规划 · 本地执行"
                          : message.answerSource === "tool"
                            ? "本地工具"
                            : message.coverage
                              ? "原文核对"
                              : message.providerName === "policy_response"
                                ? "本地规则"
                                : message.providerName === "openai_compatible"
                                  ? message.modelName
                                  : message.providerName}
                    </span>
                  )}
                </div>
                {message.role === "assistant" &&
                  !message.coverage &&
                  message.content?.startsWith("资料存在冲突") && (
                    <div className="dispute">来源说法不一致</div>
                  )}
                {message.role === "assistant" &&
                  message.state === "completed" &&
                  message.content.length >= 600 && (
                    <ReadingTools text={message.content} />
                  )}
                {message.role === "user" && editing?.id === message.id ? (
                  <div className="edit-prompt">
                    <textarea
                      aria-label="编辑问题"
                      maxLength={20000}
                      value={editing.text}
                      onChange={(e) =>
                        setEditing({ ...editing, text: e.target.value })
                      }
                    />
                    <button onClick={() => setEditing(undefined)}>取消</button>
                    <button
                      disabled={!editing.text.trim() || isAnswering}
                      onClick={() => {
                        if (input.current?.form) {
                          onResend(input.current.form, index, editing.text);
                          setEditing(undefined);
                        }
                      }}
                    >
                      发送为新版本
                    </button>
                  </div>
                ) : (
                  <MarkdownContent
                    library={studyKey}
                    pendingVisuals={
                      message.chatMode && message.state === "streaming"
                    }
                    allowVisuals={
                      message.chatMode &&
                      message.state === "completed" &&
                      message.role === "assistant"
                    }
                    renderReference={
                      message.role === "assistant"
                        ? (n, preceding) => {
                            const c = message.citations.find(
                              (c) => c.citationIndex === n,
                            );
                            return c ? (
                              <button
                                className="ref"
                                aria-label={"查看引用 " + n}
                                title={c.title}
                                onClick={() =>
                                  onSelectCitation(focusQuote(c, preceding))
                                }
                              >
                                {n}
                              </button>
                            ) : null;
                          }
                        : undefined
                    }
                    className="chat-message-content"
                    content={
                      message.content ||
                      (message.state === "stopped"
                        ? "已停止生成"
                        : message.state === "streaming"
                          ? "正在组织回答…"
                          : "暂无正文")
                    }
                  />
                )}
                {message.role === "user" &&
                  !isAnswering &&
                  editing?.id !== message.id && (
                    <button
                      type="button"
                      className="edit-question"
                      title="编辑后会保留原对话"
                      aria-label="编辑问题"
                      onClick={() =>
                        setEditing({ id: message.id, text: message.content })
                      }
                    >
                      <PenLine size={15} />
                    </button>
                  )}
                {message.role === "assistant" &&
                  message.state === "streaming" &&
                  isAnswering && (
                    <div role="status" className="generation-status">
                      {stopping
                        ? "正在停止，保留已收到的内容…"
                        : message.content
                          ? "正在生成 · " + message.content.length + " 字符"
                          : "等待模型响应…"}
                    </div>
                  )}
                {message.state === "stopped" && message.content && (
                  <small>已停止生成</small>
                )}
                {message.coverage && (
                  <CoverageReport
                    report={message.coverage}
                    citations={message.citations}
                    onSelect={(c, field) => {
                      const line = message.content
                        .split("\n")
                        .find(
                          (l) =>
                            l.startsWith("- " + field + "：") &&
                            l.endsWith("[" + c.citationIndex + "]"),
                        );
                      onSelectCitation(
                        focusQuote(
                          c,
                          line?.slice(0, line.lastIndexOf("[")) ?? "",
                        ),
                      );
                    }}
                  />
                )}
                {message.role === "assistant" &&
                  Boolean(answerTraces[message.id]?.length) && (
                    <details className="answer-trace">
                      <summary>检索过程</summary>
                      <ol>
                        {answerTraces[message.id].map((trace, index) => (
                          <li key={`${message.id}-${trace.step}-${index}`}>
                            <strong>{trace.label}</strong>
                            <span>{trace.detail}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                {message.citations.some((c) => c.quotes?.length) && (
                  <details className="inline-evidence">
                    <summary>
                      <BookOpenText size={16} aria-hidden="true" />
                      <span>逐条核对原文</span>
                      <small>
                        {message.citations.reduce(
                          (count, c) => count + (c.quotes?.length ?? 0),
                          0,
                        )}{" "}
                        段原文
                      </small>
                      <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    {message.citations.map((c) =>
                      c.quotes?.map((q, i) => (
                        <button
                          type="button"
                          key={c.citationIndex + "-" + i}
                          onClick={() =>
                            onSelectCitation({ ...c, quotes: [q] })
                          }
                        >
                          <strong>
                            [{c.citationIndex}] {c.title}
                          </strong>
                          <span>{q}</span>
                        </button>
                      )),
                    )}
                  </details>
                )}
                {message.role === "assistant" &&
                  message.citations.length > 0 && (
                    <div
                      className={
                        message.content.startsWith("资料存在冲突")
                          ? "sources compare"
                          : "sources"
                      }
                      aria-label="回答引用"
                    >
                      {message.citations.map((citation) => (
                        <button
                          key={`${message.id}-${citation.citationIndex}`}
                          onClick={() => onSelectCitation(citation)}
                          title={`查看来源：${citation.title}`}
                          type="button"
                        >
                          <span>[{citation.citationIndex}]</span>
                          <strong>{citation.title}</strong>
                          {message.content.startsWith("资料存在冲突") && (
                            <p>{citation.content}</p>
                          )}
                          {citation.sourceValidationState === "unavailable" && (
                            <small
                              className="citation-source-warning"
                              title="网页来源当前不可用；回答引用的是已入库的历史证据。"
                            >
                              来源不可用
                            </small>
                          )}
                          {citation.governanceAvailability === "expired" && (
                            <small
                              className="citation-source-warning"
                              title="资料在生成回答时已过期，作为可追溯历史证据保留并已降权。"
                            >
                              资料已过期
                            </small>
                          )}
                          {citation.conflictState === "conflicted" && (
                            <small
                              className="citation-source-warning conflict"
                              title="资料在生成回答时存在人工标记的冲突，作为可追溯历史证据保留并已降权。"
                            >
                              存在冲突
                            </small>
                          )}
                          {citation.sourceTrustLevel === "unverified" && (
                            <small
                              className="citation-source-warning unverified"
                              title="资料在生成回答时未完成来源核验。"
                            >
                              未核验
                            </small>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                {message.role === "assistant" &&
                  message.state !== "streaming" && (
                    <div
                      className="message-actions"
                      role="group"
                      aria-label="回答操作"
                    >
                      {message.state === "completed" && (
                        <FeedbackActions
                          content={message.content}
                          feedback={feedbackByMessage[message.id]}
                          isSubmitting={submittingFeedbackId === message.id}
                          messageId={message.id}
                          onFeedback={onFeedback}
                        />
                      )}
                      {!isAnswering && (
                        <div className="turn-tools">
                          {messages[index - 1]?.role === "user" && (
                            <button
                              aria-label="重新生成"
                              title="重新生成"
                              onClick={() => {
                                if (input.current?.form)
                                  onResend(
                                    input.current.form,
                                    index - 1,
                                    messages[index - 1].content,
                                  );
                              }}
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                          {message.content && (
                            <button
                              title="打开文稿"
                              aria-label="打开文稿"
                              onClick={() => showDoc(message)}
                            >
                              <BookOpen size={16} />
                              <span>打开文稿</span>
                            </button>
                          )}
                          <button
                            title="从此分支"
                            aria-label="从此分支"
                            onClick={() => onBranch(index + 1)}
                          >
                            <GitBranch size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                {message.planSteps?.length ? (
                  <div className="plan-result">
                    已执行 {message.planSteps.length} 步 ·{" "}
                    {message.planSteps
                      .map((step) =>
                        step === "review_plan" ? "复习计划" : "提问统计",
                      )
                      .join(" → ")}
                  </div>
                ) : null}
                {message.contextInfo && !message.planSteps?.length && (
                  <div className="context-info">
                    {message.contextInfo.tool
                      ? "本地工具 · " +
                        (message.contextInfo.tool === "review_plan"
                          ? "复习计划"
                          : "近七天提问量") +
                        " · 未调用模型"
                      : "已带入 " +
                        message.contextInfo.turns +
                        " 轮历史" +
                        (message.contextInfo.memoryUsed
                          ? " · 已使用学习偏好"
                          : "")}
                    {message.contextInfo.tool &&
                      message === messages.at(-1) &&
                      message.content.includes("~~~ui-json") && (
                        <button
                          className="study-follow"
                          type="button"
                          disabled={isAnswering}
                          title="切换到不检索并带入最近一轮，确认后发送"
                          onClick={() => {
                            setSource("off");
                            setTurns("1");
                            if (!input.current) return;
                            if (!input.current.value.trim())
                              input.current.value =
                                message.contextInfo?.tool === "review_plan"
                                  ? "根据刚才的计划，帮我细化第一天的任务。我要复习的主题是："
                                  : "根据刚才的提问统计，分析我的学习节奏，给出两条建议。";
                            input.current.focus();
                          }}
                        >
                          {message.contextInfo.tool === "review_plan"
                            ? "根据计划追问"
                            : "根据统计追问"}
                        </button>
                      )}
                  </div>
                )}
                {message.usage && message.usage.calls > 0 && (
                  <details className="token-info">
                    <summary>
                      {message.reasoningEffort === "low"
                        ? "轻量思考 · "
                        : message.reasoningEffort === "high"
                          ? "深入思考 · "
                          : ""}
                      {message.usage.reported < message.usage.calls
                        ? message.usage.reported
                          ? "已知 " +
                            message.usage.totalTokens +
                            " Token · 部分未返回"
                          : "网关未返回用量"
                        : message.usage.totalTokens + " Token"}
                    </summary>
                    已报告输入 {message.usage.inputTokens} · 输出{" "}
                    {message.usage.outputTokens} · 已报告{" "}
                    {message.usage.reported}/{message.usage.calls} 次 ·
                    本会话已知合计 {total.toLocaleString()} Token
                    <br />
                    统计路由、规划、改写、生成与核验的聊天接口回包，不含向量、精排或未报告的调用。
                  </details>
                )}
                {!disabled &&
                  !isAnswering &&
                  message === messages.at(-1) &&
                  message.role === "assistant" &&
                  message.content.endsWith("点击「继续生成」接着写。") && (
                    <button
                      type="submit"
                      id="continue-answer"
                      form="assistant-composer"
                      className="retry-question"
                    >
                      继续生成
                    </button>
                  )}
                {message.state === "failed" && <small>生成失败</small>}
                {message.state === "failed" && message === messages.at(-1) && (
                  <button
                    type="button"
                    className="retry-question"
                    onClick={() => {
                      if (input.current) {
                        if (!input.current.value)
                          input.current.value = lastUser;
                        input.current.focus();
                      }
                    }}
                  >
                    重新编辑问题
                  </button>
                )}
              </article>
            ))}
            {!isAnswering &&
              selectedConversationId &&
              messages.some(
                (m) => m.role === "assistant" && m.state === "completed",
              ) && (
                <Notebook
                  key={selectedConversationId}
                  cid={selectedConversationId}
                  library={libraryId}
                  onSaved={onNotesChanged}
                />
              )}
          </div>
        )}
        {!disabled && (
          <div className="ask-area">
            <form id="assistant-composer" className="ask" onSubmit={onAsk}>
              <textarea
                ref={input}
                key={selectedConversationId}
                defaultValue={practice}
                name="question"
                aria-label="向问答助手提问"
                rows={2}
                placeholder={
                  chat
                    ? source === "auto"
                      ? "提问、查资料，或让助手生成图表和自测题…"
                      : "直接提问，不检索当前资料库…"
                    : "向当前知识库提问…"
                }
                disabled={isAnswering}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    if (e.currentTarget.value.trim())
                      e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <input type="hidden" name="contextTurns" value={turns} />
              <div className="ask-controls">
                <button
                  type="button"
                  className="import-source"
                  title="导入资料"
                  aria-label="导入资料"
                  onClick={onUpload}
                >
                  <Paperclip size={17} />
                </button>
                <ChatPicker value={source} onChange={setSource} />
                {capabilities.efforts.length > 0 && (
                  <ChatPicker
                    value={capabilities.effort}
                    efforts={capabilities.efforts}
                    model={capabilities.model}
                    onChange={(effort) =>
                      setCapabilities((old) => ({ ...old, effort }))
                    }
                  />
                )}
                <StudyAssistant
                  libraryId={studyKey}
                  enabled={chat && turns !== "0"}
                  busy={isAnswering}
                  turns={turns}
                  changeTurns={setTurns}
                  suggestion={suggestion}
                  explain={explainRetrieval}
                  changeExplain={onExplainRetrievalChange}
                  insert={(command) => {
                    setSource("auto");
                    if (input.current) {
                      input.current.value = command;
                      input.current.focus();
                    }
                  }}
                />
                {isAnswering ? (
                  <button
                    type="button"
                    className="stop-stream"
                    disabled={stopping}
                    title="停止生成"
                    aria-label="停止生成"
                    onClick={onStop}
                  >
                    <Square fill="currentColor" size={15} />
                  </button>
                ) : (
                  <button
                    aria-label="发送问题"
                    title="发送问题"
                    disabled={isAnswering}
                    type="submit"
                  >
                    <ArrowUp size={20} />
                  </button>
                )}
              </div>
            </form>
            {empty && sourceCount > 0 ? (
              <div className="suggest">
                {prompts.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      if (input.current) {
                        input.current.value = t + "：";
                        input.current.focus();
                      }
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            ) : (
              <small>Enter 发送 · Shift + Enter 换行</small>
            )}
          </div>
        )}
      </section>
      {doc && (
        <AnswerDocument
          key={doc.id}
          message={doc}
          scope={studyKey}
          close={() => showDoc(undefined)}
        />
      )}
    </div>
  );
}

function FeedbackActions({
  content,
  feedback,
  isSubmitting,
  messageId,
  onFeedback,
}: {
  content: string;
  feedback: AnswerFeedback | undefined;
  isSubmitting: boolean;
  messageId: string;
  onFeedback: (
    messageId: string,
    sentiment: FeedbackSentiment,
    reasonCode?: FeedbackReason,
  ) => void;
}) {
  const [copied, status] = useState("");
  const [showReasons, setShowReasons] = useState(false);
  const selectedSentiment = feedback?.sentiment;
  const reasons: Array<{ value: FeedbackReason; label: string }> = [
    { value: "incorrect_answer", label: "回答不正确" },
    { value: "missing_evidence", label: "缺少证据" },
    { value: "irrelevant_evidence", label: "引用不相关" },
    { value: "citation_problem", label: "引用有问题" },
    { value: "outdated_information", label: "信息已过期" },
    { value: "other", label: "其他问题" },
  ];
  return (
    <div className="answer-feedback" aria-label="回答反馈">
      <div className="answer-feedback-actions">
        <button
          type="button"
          className="feedback-button"
          aria-label="复制回答"
          title="复制回答"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(content);
              status("已复制");
            } catch {
              status("请手动复制");
            }
          }}
        >
          <Copy size={16} />
        </button>
        <span role="status">{copied}</span>
        <button
          aria-label="回答有帮助"
          className={
            selectedSentiment === "helpful"
              ? "feedback-button selected"
              : "feedback-button"
          }
          disabled={isSubmitting}
          onClick={() => {
            setShowReasons(false);
            onFeedback(messageId, "helpful");
          }}
          title="回答有帮助"
          type="button"
        >
          <ThumbsUp size={16} />
        </button>
        <button
          aria-label="回答无帮助"
          className={
            selectedSentiment === "unhelpful"
              ? "feedback-button selected"
              : "feedback-button"
          }
          disabled={isSubmitting}
          onClick={() => setShowReasons((value) => !value)}
          title="回答无帮助"
          type="button"
        >
          <ThumbsDown size={16} />
        </button>
      </div>
      {showReasons && (
        <div className="feedback-reasons" role="group" aria-label="无帮助原因">
          {reasons.map((reason) => (
            <button
              className={
                feedback?.reasonCode === reason.value ? "selected" : ""
              }
              disabled={isSubmitting}
              key={reason.value}
              onClick={() => {
                setShowReasons(false);
                onFeedback(messageId, "unhelpful", reason.value);
              }}
              type="button"
            >
              {reason.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ReadingTools({ text }: { text: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const [chapters, setChapters] = useState<string[]>([]);
  function headings() {
    return bar.current
      ?.closest("article")
      ?.querySelectorAll<HTMLElement>(".chat-message-content :is(h1,h2,h3)");
  }
  useEffect(() => {
    setChapters(Array.from(headings() ?? [], (h) => h.innerText));
  }, [text]);
  return (
    <div ref={bar} className="reading-tools">
      {chapters.length > 1 && (
        <select
          aria-label="跳转章节"
          value=""
          onChange={(e) => {
            const target = headings()?.[Number(e.target.value)];
            target?.scrollIntoView({ block: "start" });
            if (target) {
              target.tabIndex = -1;
              target.focus({ preventScroll: true });
            }
          }}
        >
          <option disabled value="">
            章节目录 · {chapters.length}
          </option>
          {chapters.map((name, i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </select>
      )}
      <button type="button" onClick={() => downloadMarkdown(text)}>
        导出 Markdown
      </button>
    </div>
  );
}
