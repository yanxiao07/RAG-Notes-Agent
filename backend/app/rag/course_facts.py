"""课程问答的确定性事实提取。只从同一条原文取值，不按检索排名裁决冲突。"""

import re
from dataclasses import dataclass
from datetime import date

from app.rag.retrieval import Evidence

_SUBJECTS = {"报告截止日期": "报告", "作业截止日期": "作业", "答辩日期": "答辩"}
_GRADES = ("平时", "期末", "实验", "期中", "作业", "考勤")
_MATERIAL = "提交材料"
_DATE = re.compile(r"(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})[日号]?")
_PERCENT = re.compile(r"(?<![\d.])(100|\d{1,2}(?:\.\d+)?)\s*[%％]")
_TERM = re.compile(r"(?:20\d\d年?)?[春秋夏冬]季?学期|20\d\d[-—]20\d\d学年第[一二12]学期")
_CHANGE = re.compile(r"调整为|改为|更正为|延至|推迟至|提前至")
_TIME = re.compile(r"截止|截至|哪天|几号|何时|什么时候|日期|时间|几月|哪日|最晚")
_SUBMIT = re.compile(r"提交|上交|交齐|上传|交付|截止|截至|交报告|交作业")


@dataclass(frozen=True)
class Plan:
    fields: tuple[str, ...]
    scope: str
    ambiguous: bool = False
    course: str = ""


@dataclass(frozen=True)
class Fact:
    field: str
    value: str
    quote: str
    evidence: Evidence
    scope: str
    replaces: str = ""


@dataclass(frozen=True)
class Decision:
    action: str
    facts: tuple[Fact, ...] = ()
    missing: tuple[str, ...] = ()
    follow_up: str = ""


def _scope(text: str) -> str:
    match = _TERM.search(text)
    return (
        match[0].replace("年春", "春").replace("年秋", "秋").replace("季学期", "学期")
        if match
        else ""
    )


def _course(text: str) -> str:
    match = re.search(r"《[^《》\n]{1,48}》", text)
    return match[0] if match else ""


def plan(query: str) -> Plan:
    fields = []
    if _TIME.search(query) and re.search(r"交|截止|截至|答辩|上传", query):
        fields.extend(field for field, subject in _SUBJECTS.items() if subject in query)
    if re.search("占|权重|比重|比例|百分比|构成", query) and re.search(
        "成绩|分数|评分|期末|平时|期中", query
    ):
        fields.extend(g + "成绩" for g in _GRADES if g in query)
    if re.search(
        r"(交|上传).{0,6}(什么|哪些|材料清单)|哪些.{0,6}(提交|上交)|提交材料有哪些", query
    ) and re.search("课程|报告|作业|答辩|课设|毕业设计|实验|^提交材料", query):
        fields.append(_MATERIAL)
    ambiguous = bool(
        re.fullmatch(
            r"(?:请问)?(?:什么时候|哪天|何时|几号)(?:截止|提交|交)|截止(?:时间|日期)(?:是什么|是几号)?",
            query.strip(" ?？。"),
        )
    )
    return Plan(tuple(fields), _scope(query), ambiguous, _course(query))


def _values(field: str, text: str) -> list[str]:
    if field.endswith("成绩"):
        return [f"{float(m[1]):g}%" for m in _PERCENT.finditer(text)]
    values = []
    for match in _DATE.finditer(text):
        year, month, day = match.groups()
        try:
            parsed = date(int(year or 2000), int(month), int(day))
        except ValueError:
            continue
        values.append(parsed.isoformat() if year else parsed.isoformat()[5:])
    return values


def _extract(request: Plan, item: Evidence) -> list[Fact]:
    if item.governance_availability != "available":
        return []
    result = []
    for sentence in re.split(r"[。！？；;\n]", item.content):
        quote = sentence.strip()
        if not quote:
            continue
        course = _course(quote) or _course(item.title)
        if request.course and course != request.course:
            continue
        scope = _scope(quote) or _scope(item.title)
        if request.scope and scope != request.scope:
            continue
        if re.search(
            r"待定|暂定|拟定|预计|以正式通知为准|上次|上学期|上年度|去年|未确定|尚未|并非|不是|作废|取消|例如|假设|无需|不必",
            quote,
        ):
            continue
        for field in request.fields:
            if field == _MATERIAL:
                if re.search(
                    r"(?:提交|上传|上交).*(?:报告|源代码|源码|代码|演示文稿|附件|视频|PPT|压缩包)",
                    quote,
                ):
                    result.append(Fact(field, quote, quote, item, scope))
                continue
            subject = _SUBJECTS.get(field, field.removesuffix("成绩"))
            for clause in re.split("[，,]", quote):
                if subject not in clause and (
                    subject not in item.title
                    or any(
                        other in clause
                        for other in (*_SUBJECTS.values(), *_GRADES)
                        if other != subject
                    )
                ):
                    continue
                if (
                    field in _SUBJECTS
                    and subject != "答辩"
                    and not _SUBMIT.search(clause + item.title)
                ):
                    continue
                values = _values(field, clause)
                if len(values) == 2 and _CHANGE.search(clause):
                    result.append(Fact(field, values[1], quote, item, scope, values[0]))
                else:
                    result.extend(Fact(field, value, quote, item, scope) for value in values)
    return result


def assess(query: str, items: list[Evidence]) -> Decision:
    request = plan(query)
    if request.ambiguous:
        return Decision("clarify")
    if not request.fields:
        return Decision("pass")
    found = [f for item in items for f in _extract(request, item)]
    courses = {_course(f.quote) or _course(f.evidence.title) for f in found}
    if len(courses - {""}) > 1 or len({f.scope for f in found if f.scope}) > 1:
        return Decision("clarify")
    facts = []
    missing = []
    conflict = False
    for field in request.fields:
        group = [f for f in found if f.field == field]
        if not group:
            missing.append(field)
            continue
        # 更正只取代明确指明的同范围旧值。相互矛盾的更正仍交给用户确认。
        replaced = {(f.scope, f.replaces) for f in group if f.replaces}
        current = [f for f in group if (f.scope, f.value) not in replaced] or group
        distinct = {f.value: f for f in sorted(current, key=lambda f: bool(f.replaces))}
        if (field != _MATERIAL and len(distinct) > 1) or any(
            f.evidence.conflict_state == "conflicted" for f in current
        ):
            conflict = True
        facts.extend(distinct.values())
    follow_up = ""
    if missing and not conflict:
        hints = [
            "占比 权重" if f.endswith("成绩") else "清单 附件" if f == _MATERIAL else "时间 通知"
            for f in missing
        ]
        # 多个分项一起重复搜索会偏向目录与标题，用共同的值类型寻找评分细则。
        if len(missing) > 1 and all(f.endswith("成绩") for f in missing):
            targets = ["成绩占比 %"]
        else:
            targets = [*missing, *dict.fromkeys(hints)]
        follow_up = " ".join(filter(None, [request.course, request.scope, *targets]))
    action = "conflict" if conflict else "answer"
    if missing and not conflict:
        action = "partial" if facts else "insufficient"
    return Decision(action, tuple(facts), tuple(missing), follow_up)
