"""仅将当前请求交给规划器。先验证完整计划，再执行只读步骤。"""

import re
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.agent.contracts import ToolContext
from app.agent.review_plan import PlanInput
from app.agent.study_tools import run_study_tool
from app.core.chat_gateway import post_chat
from app.core.chat_usage import record_response
from app.core.config import Settings
from app.core.model_resilience import model_call_slot
from app.rag.query_routing import QueryRoute


class ActivityStep(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: Literal["study_activity"]


class PlanStep(PlanInput):
    tool: Literal["review_plan"]


class StudyPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    steps: list[ActivityStep | PlanStep] = Field(min_length=1, max_length=2)


def plan_study(
    session: Session, context: ToolContext, question: str, settings: Settings, effort: str
) -> tuple[QueryRoute | None, list[str]]:
    activity = bool(re.search("学情|提问量|提问次数|问了多少|提问统计", question))
    schedule = bool(re.search("复习计划|复习安排|安排.{0,10}复习", question))
    if not activity and not (schedule and re.search("分钟|小时|半钟头", question)):
        return None, []
    request = {
        "model": settings.llm_model,
        "max_tokens": 1024,
        "stream": False,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": (
                    "规划只读工具调用。只输出 JSON，按用户意图选择必要步骤，每种最多一次。"
                    '示例 {"steps":[{"tool":"study_activity"},'
                    '{"tool":"review_plan","days":7,"minutes":30}]}。'
                    "study_activity 只统计本库近七天提问量。"
                    "review_plan 需要明确的天数和每天分钟数，"
                    "把中文数字和小时换算成整数。参数缺失或无适用工具则返回空 steps，禁止猜测。"
                ),
            },
            {"role": "user", "content": question},
        ],
    }
    if effort != "auto":
        request["reasoning_effort"] = effort
    try:
        with model_call_slot(settings, operation="chat_completion"):
            response = post_chat(
                settings.llm_base_url.rstrip("/") + "/chat/completions",
                headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                json=request,
                timeout=min(30, settings.llm_timeout_seconds),
            )
        response.raise_for_status()
        data = response.json()
        record_response(data)
        choice = data["choices"][0]
        if choice.get("finish_reason") == "length":
            raise ValueError()
        content = choice["message"]["content"].strip()
        if content.startswith("```") and content.endswith("```"):
            content = re.sub(r"^```(?:json)?\s*", "", content[:-3], flags=re.IGNORECASE)
        steps = StudyPlan.model_validate_json(content).steps
        names = [s.tool for s in steps]
        if (
            len(set(names)) != len(names)
            or ("study_activity" in names and not activity)
            or ("review_plan" in names and not schedule)
        ):
            raise ValueError()
    except (httpx.HTTPError, ValueError, IndexError, KeyError, TypeError, AttributeError):
        return QueryRoute(
            "direct",
            "plan_failed",
            "未能确认可执行的学习计划。可用 /学情 查看统计，"
            "或输入 /复习计划 7 30 指定天数和每天分钟数。",
        ), []
    parts = []
    for i, step in enumerate(steps, 1):
        command = f"/复习计划 {step.days} {step.minutes}" if isinstance(step, PlanStep) else "/学情"
        route = run_study_tool(session, context, command)
        if route is None or not route.response_text:
            raise RuntimeError("unregistered study action")
        label = "提问统计" if step.tool == "study_activity" else "复习计划"
        parts.append(f"**{i}. {label}**\n\n{route.response_text}")
    return QueryRoute("direct", "study_plan", "\n\n".join(parts)), names
