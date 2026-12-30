import { useState } from "react";
import type { FormEvent } from "react";
import {
  Bot,
  Archive,
  MessageSquarePlus,
  Pencil,
  Send,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type {
  AnswerFeedback,
  AnswerTrace,
  Citation,
  Conversation,
  ConversationMessage,
  FeedbackReason,
  FeedbackSentiment,
} from "../api";
import { MarkdownContent } from "./MarkdownContent";
import { formatConversationDate } from "./dates";
type AssistantPanelProps = {
  answerTraces: Record<string, AnswerTrace[]>;
  feedbackByMessage: Record<string, AnswerFeedback>;
  conversations: Conversation[];
  disabled: boolean;
  explainRetrieval: boolean;
  isAnswering: boolean;
  messages: ConversationMessage[];
  onAsk: (event: FormEvent<HTMLFormElement>) => void;
  onExplainRetrievalChange: (enabled: boolean) => void;
  onFeedback: (
    messageId: string,
    sentiment: FeedbackSentiment,
    reasonCode?: FeedbackReason,
  ) => void;
  onNewConversation: () => void;
  onRenameConversation: (conversation: Conversation) => void;
  onArchiveConversation: (conversation: Conversation) => void;
  onSelectCitation: (citation: Citation) => void;
  onSelectConversation: (conversationId: string) => void;
  selectedConversationId: string | null;
  submittingFeedbackId: string | null;
};

export function AssistantPanel({
  answerTraces,
  feedbackByMessage,
  conversations,
  disabled,
  explainRetrieval,
  isAnswering,
  messages,
  onAsk,
  onExplainRetrievalChange,
  onFeedback,
  onNewConversation,
  onRenameConversation,
  onArchiveConversation,
  onSelectCitation,
  onSelectConversation,
  selectedConversationId,
  submittingFeedbackId,
}: AssistantPanelProps) {
  return (
    <section className="assistant-panel" aria-label="问答助手">
      <div className="assistant-heading">
        <div>
          <p className="eyebrow">
            <Bot size={14} aria-hidden="true" />
            Grounded answer
          </p>
          <h2>问答助手</h2>
          <p>每次回答仅基于当前知识库检索到的证据。</p>
        </div>
        <button
          aria-label="新建问答"
          className="icon-button subtle"
          disabled={disabled || isAnswering}
          onClick={onNewConversation}
          title="新建问答"
          type="button"
        >
          <MessageSquarePlus size={18} />
        </button>
      </div>
      <label className="explain-retrieval-toggle">
        <input
          checked={explainRetrieval}
          disabled={disabled || isAnswering}
          onChange={(event) => onExplainRetrievalChange(event.target.checked)}
          type="checkbox"
        />
        <span>显示检索过程</span>
      </label>
      {conversations.length > 0 && (
        <section className="conversation-history" aria-label="历史问答">
          <div className="conversation-history-heading">
            <span>历史问答</span>
            <span>{conversations.length} 个会话</span>
          </div>
          <div className="conversation-history-list">
            {conversations.map((conversation) => (
              <div
                className={
                  conversation.id === selectedConversationId
                    ? "conversation-history-item selected"
                    : "conversation-history-item"
                }
                key={conversation.id}
              >
                <button
                  aria-pressed={conversation.id === selectedConversationId}
                  className="conversation-history-select"
                  onClick={() => onSelectConversation(conversation.id)}
                  type="button"
                >
                  <strong>{conversation.title}</strong>
                  <small>
                    {formatConversationDate(conversation.updatedAt)}
                  </small>
                </button>
                <div className="conversation-history-actions">
                  <button
                    aria-label={`重命名 ${conversation.title}`}
                    className="icon-button subtle"
                    disabled={isAnswering}
                    onClick={() => onRenameConversation(conversation)}
                    title="重命名问答"
                    type="button"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    aria-label={`归档 ${conversation.title}`}
                    className="icon-button subtle danger"
                    disabled={isAnswering}
                    onClick={() => onArchiveConversation(conversation)}
                    title="归档问答"
                    type="button"
                  >
                    <Archive size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="conversation-thread" aria-live="polite">
        {messages.length === 0 ? (
          <div className="assistant-empty">
            <Bot size={30} aria-hidden="true" />
            <h3>从资料出发</h3>
            <p>提出问题后，回答会附带可回查的来源定位。</p>
          </div>
        ) : (
          messages.map((message) => (
            <article
              className={
                message.role === "user"
                  ? "chat-message user"
                  : "chat-message assistant"
              }
              key={message.id}
            >
              <div className="chat-message-meta">
                {message.role === "user" ? "你" : "Agent"}
                {message.role === "assistant" && message.providerName && (
                  <span>{message.providerName}</span>
                )}
              </div>
              <MarkdownContent
                className="chat-message-content"
                content={message.content || "正在生成回答..."}
              />
              {message.role === "assistant" &&
                answerTraces[message.id]?.length && (
                  <details className="answer-trace" open>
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
              {message.role === "assistant" && message.citations.length > 0 && (
                <div className="message-citations" aria-label="回答引用">
                  {message.citations.map((citation) => (
                    <button
                      key={`${message.id}-${citation.citationIndex}`}
                      onClick={() => onSelectCitation(citation)}
                      title={`查看来源：${citation.title}`}
                      type="button"
                    >
                      <span>[{citation.citationIndex}]</span>
                      {citation.title}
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
                message.state === "completed" && (
                  <FeedbackActions
                    feedback={feedbackByMessage[message.id]}
                    isSubmitting={submittingFeedbackId === message.id}
                    messageId={message.id}
                    onFeedback={onFeedback}
                  />
                )}
              {message.state === "failed" && <small>生成失败</small>}
            </article>
          ))
        )}
      </div>
      <form className="assistant-composer" onSubmit={onAsk}>
        <textarea
          aria-label="向问答助手提问"
          disabled={disabled || isAnswering}
          name="question"
          placeholder="向当前知识库提问"
          rows={2}
        />
        <button
          aria-label="发送问题"
          disabled={disabled || isAnswering}
          title="发送问题"
          type="submit"
        >
          <Send size={17} />
        </button>
      </form>
    </section>
  );
}

function FeedbackActions({
  feedback,
  isSubmitting,
  messageId,
  onFeedback,
}: {
  feedback: AnswerFeedback | undefined;
  isSubmitting: boolean;
  messageId: string;
  onFeedback: (
    messageId: string,
    sentiment: FeedbackSentiment,
    reasonCode?: FeedbackReason,
  ) => void;
}) {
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
          <ThumbsUp size={14} />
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
          <ThumbsDown size={14} />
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
