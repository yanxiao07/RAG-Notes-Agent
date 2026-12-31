"""供对话工具与独立 MCP 进程复用的纯计算逻辑。"""

from pydantic import BaseModel, ConfigDict, Field


class PlanInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    days: int = Field(ge=1, le=30)
    minutes: int = Field(ge=10, le=240)


def review_plan(days: int, minutes: int) -> dict:
    """按可用天数和每天分钟数分配回顾、练习和纠错时间。"""
    PlanInput(days=days, minutes=minutes)
    rows = []
    for i in range(1, days + 1):
        # 首日梳理，之后增加主动回忆，最后一天留出更多时间订正。
        recap = minutes * (4 if i == 1 else 2) // 10
        errors = minutes * (3 if i == days else 2) // 10
        rows.append([f"第{i}天", recap, minutes - recap - errors, errors])
    return {
        "title": f"{days} 天复习计划 · 共 {days * minutes} 分钟",
        "blocks": [
            {
                "type": "chart",
                "kind": "bar",
                "columns": ["日期", "回顾（分）", "练习（分）", "纠错（分）"],
                "rows": rows,
            },
            {
                "type": "steps",
                "items": [
                    {"title": "回顾", "text": "合上讲义，先写下能回忆的要点，再核对原文。"},
                    {"title": "练习", "text": "优先重做错题，再独立完成一道同类新题。"},
                    {"title": "纠错", "text": "记录出错原因，选出下次要重做的题目。"},
                ],
            },
        ],
    }
