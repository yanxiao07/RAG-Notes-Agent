"""仅将当前请求交给规划器。先验证完整计划，再执行只读步骤。"""

import re
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.agent.contracts import ToolContext
from app.agent.review_plan import PlanInput
from app.agent.study_tools import Activity, Schedule, render_result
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
    # 模型只提出候选计划。显式时间约束优先，先获取依赖，再根据观察分配任务。
    plan = next((s for s in steps if isinstance(s, PlanStep)), None)
    parts: list[str] = []
    executed: list[str] = []
    changes = []
    days = re.search(r"(\d{1,4})\s*天(?=的?复习|[，, ]*每天)", question)
    minutes = re.search(r"每天\s*(\d{1,4})\s*分钟", question)
    if schedule and days and minutes:
        try:
            explicit = PlanStep(tool="review_plan", days=int(days[1]), minutes=int(minutes[1]))
        except ValueError:
            return QueryRoute("direct", "plan_failed", "天数需在 1–30 之间，每天 10–240 分钟。"), []
        if explicit != plan:
            changes.append("按明确给出的天数和分钟数修正排期")
            plan = explicit
    history = None
    if activity:
        if names[0] != "study_activity":
            changes.append("先补做提问统计")
        result = Activity(session).execute(context, {})
        executed.append("study_activity")
        parts.append(f"**1. 提问统计**\n\n{render_result('study_activity', result).response_text}")
        if isinstance(result.data, dict):
            history = sum(row[1] for row in result.data["blocks"][0]["rows"])
    if schedule and not plan:
        parts.append("尚未确认复习时长，请补充天数和每天可用的分钟数。")
    if plan:
        result = Schedule().execute(context, plan.model_dump(exclude={"tool"}))
        executed.append("review_plan")
        assert isinstance(result.data, dict)
        chart, tasks = result.data["blocks"]
        rows = chart["rows"]
        if history is not None:
            # 无历史时将首日一半时间用于诊断，保留纠错预算。
            if history == 0:
                changes.append("暂无历史提问，首日先做摸底")
                rows[0][2] = plan.minutes // 2
                tasks["items"][1]["text"] = "首日闭卷做一组基础题，标注不确定的知识点。"
            else:
                changes.append("已有提问记录，首日增加主动回忆")
                rows[0][2] = plan.minutes * 6 // 10
                tasks["items"][1]["text"] = "首日回看旧问题，遮住回答重做，再对照原解。"
            rows[0][1] = plan.minutes - rows[0][2] - rows[0][3]
        if len(rows) != plan.days or any(sum(row[1:]) != plan.minutes for row in rows):
            parts.append("排期未通过时间校验，已撤回该表。请重新指定时长。")
        else:
            parts.append(
                f"**{len(executed)}. 复习计划**\n\n"
                f"{render_result('review_plan', result).response_text}"
            )
    if changes:
        parts.insert(0, "> **重新规划** · " + "，".join(changes) + "。")
    return QueryRoute("direct", "study_plan", "\n\n".join(parts)), executed
