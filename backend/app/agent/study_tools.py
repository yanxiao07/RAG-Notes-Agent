"""通用对话中的本地只读工具，只接收白名单参数。"""

import json
import re
from collections import Counter
from datetime import UTC, datetime, timedelta, timezone

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent.contracts import AgentToolRegistry, ToolContext, ToolDefinition, ToolResult
from app.agent.review_plan import PlanInput, review_plan
from app.domain.agent.models import Conversation, ConversationMessage
from app.rag.query_routing import QueryRoute


class NoArguments(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Schedule:
    name = "review_plan"
    description = "分配复习时间"
    is_write_operation = False

    def execute(self, context: ToolContext, arguments: dict[str, object]) -> ToolResult:
        args = PlanInput.model_validate(arguments)
        return ToolResult(
            "按每天可用时间分配任务。可切换图表或查看每日明细。",
            review_plan(args.days, args.minutes),
        )


class Activity:
    name = "study_activity"
    description = "本库近七天提问统计"
    is_write_operation = False

    def __init__(self, session: Session):
        self.session = session

    def execute(self, context: ToolContext, arguments: dict[str, object]) -> ToolResult:
        tz = timezone(timedelta(hours=8))
        start = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(
            days=6
        )
        times = self.session.scalars(
            select(ConversationMessage.created_at)
            .join(Conversation, Conversation.id == ConversationMessage.conversation_id)
            .where(
                Conversation.workspace_id == context.workspace_id,
                Conversation.knowledge_base_id == context.knowledge_base_id,
                Conversation.state == "active",
                ConversationMessage.workspace_id == context.workspace_id,
                ConversationMessage.role == "user",
                ConversationMessage.state == "completed",
                ConversationMessage.created_at >= start.astimezone(UTC),
            )
        )
        counts = Counter(
            (t if t.tzinfo else t.replace(tzinfo=UTC)).astimezone(tz).date() for t in times
        )
        dates = [start.date() + timedelta(days=i) for i in range(7)]
        return ToolResult(
            "统计当前资料库所有活跃会话的用户消息，含工具请求，不含本次。按北京时间分日。",
            {
                "title": f"近七天 · {sum(counts[d] for d in dates)} 次提问",
                "blocks": [
                    {
                        "type": "chart",
                        "kind": "bar",
                        "columns": ["日期", "提问次数"],
                        "rows": [[d.strftime("%m/%d"), counts[d]] for d in dates],
                    }
                ],
            },
        )


def run_study_tool(session: Session, context: ToolContext, query: str) -> QueryRoute | None:
    q = query.strip().rstrip("？?。")
    args: dict[str, object] = {}
    if q in ("/学情", "查看学情", "最近七天我提了多少个问题", "本库近七天提问统计", "近七天提问量"):
        name = "study_activity"
    elif q.startswith("/复习计划") or re.fullmatch(
        r"(?:帮我)?(?:生成|制定)?\d{1,2}天复习计划[，, ]每天\d{1,3}分钟", q
    ):
        name = "review_plan"
        match = re.fullmatch(r"/复习计划\s+(\d{1,2})\s+(\d{1,3})", q) or re.fullmatch(
            r"(?:帮我)?(?:生成|制定)?(\d{1,2})天复习计划[，, ]每天(\d{1,3})分钟", q
        )
        if match:
            args = dict(days=int(match[1]), minutes=int(match[2]))
    else:
        return None
    registry = AgentToolRegistry(
        [
            ToolDefinition(t.name, t.description, schema, False, t)
            for t, schema in [(Schedule(), PlanInput), (Activity(session), NoArguments)]
        ]
    )
    tool = registry.get(name)
    try:
        params = tool.validate_arguments(args)
    except ValueError:
        return QueryRoute(
            "direct", name, "请输入 /复习计划 天数 每天分钟数。天数 1–30，每天 10–240 分钟。"
        )
    result = tool.handler.execute(context, params)
    return render_result(name, result)


def render_result(name: str, result: ToolResult) -> QueryRoute:
    data = json.dumps(result.data, ensure_ascii=False, separators=(",", ":"))
    return QueryRoute("direct", name, f"{result.content}\n\n~~~ui-json\n{data}\n~~~")
