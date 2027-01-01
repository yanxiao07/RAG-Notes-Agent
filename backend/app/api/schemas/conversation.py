"""问答会话和 SSE 事件的 API 模型。"""

from datetime import datetime
from typing import Literal

from pydantic import Field, model_validator

from app.api.schemas.knowledge import ApiModel


class CreateConversationRequest(ApiModel):
    knowledge_base_id: str
    title: str = Field(default="新建问答", min_length=1, max_length=240)


class UpdateConversationRequest(ApiModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    pinned: bool | None = None

    @model_validator(mode="after")
    def require_change(self):
        if self.title is None and self.pinned is None:
            raise ValueError("请指定标题或置顶状态")
        return self


class BranchRequest(ApiModel):
    before: str | None = None


class StopRequest(ApiModel):
    message_id: str


class HistorySearch(ApiModel):
    query: str = Field(min_length=1, max_length=200)


class CreateConversationMessageRequest(ApiModel):
    content: str = Field(min_length=1, max_length=20_000)
    explain_retrieval: bool = False
    source_mode: Literal["auto", "library", "off"] | None = None
    reasoning_effort: Literal["auto", "low", "high"] = "auto"
    chat_mode: bool = False
    context_turns: int = Field(default=3, ge=0, le=3)
    study_memory: str = Field(default="", max_length=320)

    @model_validator(mode="after")
    def check_memory(self):
        if self.study_memory and (
            self.source_mode == "library" or (self.source_mode is None and not self.chat_mode)
        ):
            raise ValueError("仅通用对话可使用学习记忆")
        return self


class StudyContext(ApiModel):
    turns: int
    memory_used: bool
    tool: Literal["study_activity", "review_plan"] | None = None


class CitationResponse(ApiModel):
    quotes: list[str] = Field(default_factory=list)
    citation_index: int
    source_type: str
    source_id: str
    title: str
    content: str
    locator: str
    score: float
    source_url: str | None = None
    source_validation_state: str = "not_applicable"
    source_is_approved: bool = False
    # 引用保存生成当次的治理快照，历史回答不因资料后续调整而被静默改写。
    source_trust_level: str = "standard"
    governance_availability: str = "available"
    conflict_state: str = "none"


class ConversationResponse(ApiModel):
    pinned: bool = False
    parent_id: str | None = None
    fork_turn: int | None = None
    id: str
    workspace_id: str
    knowledge_base_id: str
    title: str
    state: str
    created_at: datetime
    updated_at: datetime


class ConversationListResponse(ApiModel):
    has_more: bool = False
    items: list[ConversationResponse]


class CoverageCell(ApiModel):
    field: str
    state: Literal["found", "added", "missing", "conflict"]
    citations: list[int]


class EvidenceCoverage(ApiModel):
    cells: list[CoverageCell]
    retried: bool
    new_sources: int
    stop: str


class ChatUsage(ApiModel):
    calls: int
    reported: int
    input_tokens: int
    output_tokens: int
    total_tokens: int


class ConversationMessageResponse(ApiModel):
    plan_steps: list[str] = Field(default_factory=list)
    answer_source: str | None = None
    reasoning_effort: str | None = None
    context_info: StudyContext | None = None
    usage: ChatUsage | None = None
    chat_mode: bool = False
    coverage: EvidenceCoverage | None = None
    id: str
    workspace_id: str
    conversation_id: str
    role: str
    content: str
    state: str
    citations: list[CitationResponse]
    provider_name: str | None
    model_name: str | None
    created_at: datetime
    updated_at: datetime


class ConversationMessageListResponse(ApiModel):
    items: list[ConversationMessageResponse]


class SubmitAnswerFeedbackRequest(ApiModel):
    sentiment: Literal["helpful", "unhelpful"]
    reason_code: (
        Literal[
            "incorrect_answer",
            "missing_evidence",
            "irrelevant_evidence",
            "citation_problem",
            "outdated_information",
            "other",
        ]
        | None
    ) = None


class AnswerFeedbackResponse(ApiModel):
    id: str
    assistant_message_id: str
    agent_run_id: str
    sentiment: str
    reason_code: str | None
    stage_event_ids: list[str]
    created_at: datetime
    updated_at: datetime


class FeedbackTriageResponse(ApiModel):
    id: str
    feedback_id: str
    category: str
    state: str
    resolution_target: str | None
    reviewer_id: str | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class SubmitAnswerFeedbackResponse(ApiModel):
    feedback: AnswerFeedbackResponse
    triage: FeedbackTriageResponse | None


class FeedbackTriageListResponse(ApiModel):
    items: list[FeedbackTriageResponse]


class ReviewFeedbackTriageRequest(ApiModel):
    state: Literal["open", "in_review", "resolved", "dismissed"]
    resolution_target: Literal["knowledge_draft", "evaluation_case", "product_bug"] | None = None


class FeedbackKnowledgeDraftResponse(ApiModel):
    id: str
    feedback_triage_id: str
    knowledge_base_id: str
    title: str
    content: str
    state: Literal["pending", "approved", "rejected"]
    reviewer_id: str | None
    reviewed_at: datetime | None
    created_note_id: str | None
    created_at: datetime
    updated_at: datetime


class FeedbackKnowledgeDraftListResponse(ApiModel):
    items: list[FeedbackKnowledgeDraftResponse]


class CreateFeedbackKnowledgeDraftRequest(ApiModel):
    feedback_triage_id: str
    title: str = Field(min_length=1, max_length=240)
    content: str = Field(min_length=1, max_length=100_000)


class ReviewFeedbackKnowledgeDraftRequest(ApiModel):
    decision: Literal["approved", "rejected"]


class FeedbackEvaluationCaseResponse(ApiModel):
    id: str
    feedback_triage_id: str
    knowledge_base_id: str
    query: str
    expected_source_titles: list[str]
    required_keywords: list[str]
    limit: int
    state: Literal["pending", "approved", "rejected"]
    reviewer_id: str | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class FeedbackEvaluationCaseListResponse(ApiModel):
    items: list[FeedbackEvaluationCaseResponse]


class CreateFeedbackEvaluationCaseRequest(ApiModel):
    feedback_triage_id: str
    query: str = Field(min_length=1, max_length=2_000)
    expected_source_titles: list[str] = Field(min_length=1, max_length=20)
    required_keywords: list[str] = Field(default_factory=list, max_length=30)
    limit: int = Field(default=5, ge=1, le=20)


class ReviewFeedbackEvaluationCaseRequest(ApiModel):
    decision: Literal["approved", "rejected"]
