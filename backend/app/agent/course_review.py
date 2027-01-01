"""在会话内做一次有预算的补检，并把可核对的原文绑定到最终编号。"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from time import perf_counter

from app.agent.grounded import facets, select_quotes
from app.core.config import Settings
from app.extensions.contracts import ChatTurn
from app.rag.context_budget import (
    ContextBudgetStats,
    EvidenceBudgetBuilder,
    estimate_evidence_tokens,
)
from app.rag.course_facts import Decision, assess, plan
from app.rag.retrieval import Evidence, fuse_query_evidence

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
    positions: dict[str, list[int]] | None = None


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


def review(
    query: str,
    search: Callable[[str], list[Evidence]],
    settings: Settings,
    *,
    adaptive: bool = False,
    effort: str = "auto",
) -> Review:
    start = perf_counter()
    request = plan(query)
    items = [] if request.ambiguous else search(query)
    decision = assess(query, items)
    builder = EvidenceBudgetBuilder(max_tokens=settings.rag_context_max_tokens)
    if decision.action == "pass" and adaptive and items:
        topics = facets(query)
        initial = {item.locator for item in items}
        # 主问题保留首条，分项定义各预留一个位置，其余候选沿用多路 RRF 排序。
        priority = {items[0].locator: items[0]}
        remaining = settings.agentic_rag_token_budget - estimate_evidence_tokens(items[0])
        rankings: list[list[Evidence]] = []
        retries = 0
        stop = ""
        for topic in topics:
            if retries + 1 >= settings.agentic_rag_max_steps or remaining <= 0:
                stop = "补检预算已用完"
                break
            if (perf_counter() - start) * 1000 >= settings.agentic_rag_max_latency_ms:
                stop = "达到补检时间上限"
                break
            retries += 1
            hits = search(topic)
            rankings.append(hits)
            definition = re.compile(
                re.escape(topic)
                + r"\s*(?:[（(][^()（）\n]{1,16}[）)])?\s*(?:是|指|表示|定义为|用于|为|[:：])",
                re.I,
            )
            direct = next((hit for hit in hits if definition.search(hit.content)), None)
            if direct and direct.locator not in priority:
                priority[direct.locator] = direct
                remaining -= estimate_evidence_tokens(direct)
        if rankings:
            for hit in fuse_query_evidence(rankings, limit=3):
                if hit.locator not in initial:
                    priority.setdefault(hit.locator, hit)
            items = list({**priority, **{item.locator: item for item in items}}.values())
        # 在问答与 Agent 预算的交集内选句。截断导致的残句不能作为证据。
        builder = EvidenceBudgetBuilder(
            max_tokens=min(settings.rag_context_max_tokens, settings.agentic_rag_token_budget)
        )
        supplied, stats = builder.build(items, allow_truncation=False)
        positions: dict[str, list[int]] = {}
        answer, cells = select_quotes(query, topics, supplied, settings, effort, positions)
        added = sum(e.locator not in initial for e in supplied)
        coverage = (
            dict(cells=cells, retried=bool(retries), newSources=added, stop=stop)
            if topics and cells
            else None
        )
        detail = f"分项补检 {retries} 次，新增 {added} 条；原句核验 " + (
            f"{sum(c['state'] == 'found' for c in cells)}/{len(cells)}" if cells else "未完成"
        )
        if stop:
            detail += f"；{stop}"
        return Review(items, supplied, stats, "extract", answer, detail, coverage, positions)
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
