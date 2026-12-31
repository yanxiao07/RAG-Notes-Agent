"""在会话内做一次有预算的补检，并把可核对的原文绑定到最终编号。"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from time import perf_counter

from app.core.config import Settings
from app.extensions.contracts import ChatTurn
from app.rag.context_budget import (
    ContextBudgetStats,
    EvidenceBudgetBuilder,
    estimate_evidence_tokens,
)
from app.rag.course_facts import Decision, assess, plan
from app.rag.retrieval import Evidence

CLARIFICATION = "请明确课程、学期和事项。你问的是报告提交、作业截止还是答辩时间？"


def resolve_reply(query: str, history: list[ChatTurn]) -> str:
    """只续接紧邻的系统澄清，不修改原问题快照或引入其他会话。"""
    if len(history) < 2 or history[-1].role != "assistant" or history[-1].content != CLARIFICATION:
        return query
    previous = history[-2]
    if previous.role != "user":
        return query
    reply = query.strip(" 。！？!?")
    if plan(previous.content).ambiguous and re.fullmatch(
        r"(?:我问的是|我说的是|是)?(?:课程设计)?(?:报告|作业|答辩)(?:提交|截止|时间)?", reply
    ):
        return reply + "什么时候截止？"
    scope = plan(reply)
    if (scope.scope or scope.course) and not scope.fields and len(reply) <= 60:
        return reply + " " + previous.content
    return query


@dataclass(frozen=True)
class Review:
    retrieved: list[Evidence]
    supplied: list[Evidence]
    budget: ContextBudgetStats
    action: str
    answer: str | None
    detail: str
    coverage: dict[str, object] | None = None


def _render(decision: Decision, supplied: list[Evidence]) -> str:
    if decision.action == "clarify":
        return CLARIFICATION
    indexes = {item.locator: i for i, item in enumerate(supplied, 1)}
    lines = []
    if decision.action == "conflict":
        lines.append("资料存在冲突，无法确定哪一项有效。请向任课老师核实。")
    for fact in decision.facts:
        # 引用编号只能来自本轮上下文，原文里的方括号编号按普通字符展示。
        quote = re.sub(r"\[(\d+)\]", r"［\1］", fact.quote)
        label = "更正依据" if fact.replaces else fact.field
        lines.append(f"- {label}：{quote} [{indexes[fact.evidence.locator]}]")
    if decision.missing:
        lines.append(f"现有资料证据不足，无法确认{'、'.join(decision.missing)}。")
    return "\n\n".join(lines)


def review(query: str, search: Callable[[str], list[Evidence]], settings: Settings) -> Review:
    start = perf_counter()
    request = plan(query)
    items = [] if request.ambiguous else search(query)
    decision = assess(query, items)
    builder = EvidenceBudgetBuilder(max_tokens=settings.rag_context_max_tokens)
    if decision.action == "pass":
        supplied, stats = builder.build(items)
        return Review(items, supplied, stats, "pass", None, "")
    detail = "待核对：" + "、".join(request.fields) if request.fields else "事项不明确"
    initial_missing = set(decision.missing)
    stop = ""
    added = 0
    retried = False
    if decision.follow_up:
        if not settings.agentic_rag_enabled or settings.agentic_rag_max_steps < 2:
            stop = "未启用或步数受限"
        elif (
            sum(estimate_evidence_tokens(item) for item in items)
            >= settings.agentic_rag_token_budget
        ):
            stop = "证据预算已用完"
        elif (perf_counter() - start) * 1000 >= settings.agentic_rag_max_latency_ms:
            stop = "达到时间上限"
        elif decision.follow_up.strip() == query.strip():
            stop = "查询重复"
        if stop:
            detail += f"；未补检（{stop}）"
        else:
            retried = True
            merged = {item.locator: item for item in items}
            before = len(merged)
            remaining = settings.agentic_rag_token_budget - sum(
                estimate_evidence_tokens(item) for item in merged.values()
            )
            for item in search(decision.follow_up):
                if item.locator in merged:
                    continue
                cost = estimate_evidence_tokens(item)
                if cost > remaining:
                    stop = "部分候选超出证据预算"
                    continue
                remaining -= cost
                merged[item.locator] = item
            added = len(merged) - before
            detail += f"；补检{'、'.join(decision.missing)}，新增 {added} 条"
            items = list(merged.values())
            decision = assess(query, items)
    sources = {f.evidence.locator: f.evidence for f in decision.facts}
    supplied, stats = builder.build(list(sources.values()))
    by_locator = {item.locator: item.content for item in supplied}
    # 不因截断或预算排除了冲突一方，就将另一方误报为唯一结论。
    if any(f.quote not in by_locator.get(f.evidence.locator, "") for f in decision.facts):
        prefix = "检测到资料冲突。" if decision.action == "conflict" else ""
        return Review(
            items,
            [],
            stats,
            "budget",
            prefix + "证据超出上下文预算，无法完整核对。请缩小问题范围。",
            detail + "；证据预算不足",
        )
    label = {
        "answer": "已核对原文",
        "partial": "仍有缺项",
        "conflict": "来源冲突",
        "clarify": "需要澄清",
        "insufficient": "证据不足",
    }[decision.action]
    cells = []
    indexes = {item.locator: i for i, item in enumerate(supplied, 1)}
    if decision.action != "clarify":
        for field in request.fields:
            refs = sorted({indexes[f.evidence.locator] for f in decision.facts if f.field == field})
            state = (
                "missing"
                if not refs
                else "conflict"
                if field in decision.conflicts
                else "added"
                if field in initial_missing
                else "found"
            )
            cells.append(dict(field=field, state=state, citations=refs))
    coverage: dict[str, object] | None = (
        dict(cells=cells, retried=retried, newSources=added, stop=stop) if cells else None
    )
    return Review(
        items,
        supplied,
        stats,
        decision.action,
        _render(decision, supplied),
        detail + "；" + label,
        coverage,
    )
