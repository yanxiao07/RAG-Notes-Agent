from app.rag.course_facts import assess, plan
from app.rag.retrieval import Evidence


def source(text: str, name: str = "通知") -> Evidence:
    return Evidence("note", text, name, text, 1, text)


def test_deadline_conflict_correction_and_scope() -> None:
    query = "课程设计报告什么时候截止？"
    june = source("课程设计报告应在6月18日前提交。答辩日期为6月21日。")
    later = source("课程设计报告的提交截止日期为6月21日。")
    assert assess(query, [june]).action == "answer"
    assert assess(query, [june, later]).action == "conflict"
    correction = source("报告提交日期由6月18日调整为6月21日。")
    result = assess(query, [later, correction, june])
    assert result.action == "answer"
    assert {f.value for f in result.facts} == {"06-21"}
    old = source("报告截止日期为6月18日。", "2025年春季学期")
    new = source("报告截止日期为6月21日。", "2026年春季学期")
    assert assess(query, [old, new]).action == "clarify"
    assert assess("2026年春季学期" + query, [old, new]).facts[0].value == "06-21"
    assert assess(query, [source("答辩日期为6月21日。")]).action == "insufficient"
    assert assess("什么时候截止？", []).action == "clarify"


def test_weight_breakdown_and_targeted_search() -> None:
    query = "平时成绩和期末成绩各占多少？"
    first = source("平时成绩占30%，实验成绩占20%。")
    partial = assess(query, [first])
    assert partial.action == "partial"
    assert partial.missing == ("期末成绩",)
    assert "期末成绩" in partial.follow_up and "平时成绩" not in partial.follow_up
    assert assess(query, [first, source("期末成绩占50%。")]).action == "answer"
    assert assess("平时成绩占比是多少？", [first, source("平时成绩为40%。")]).action == "conflict"
    assert assess("报告需要提交哪些材料？", [source("需提交报告和源码。")]).action == "answer"
    assert not plan("请解释梯度下降的原理。").fields


def test_distinct_subjects_and_non_course_queries() -> None:
    from dataclasses import replace

    query = "报告什么时候截止？"
    row = source("报告截止6月18日，答辩6月21日。")
    assert [f.value for f in assess(query, [row]).facts] == ["06-18"]
    assert assess(query, [replace(row, governance_availability="expired")]).action == "insufficient"
    assert assess(query, [source("报告截止时间待定，参考去年6月18日。")]).action == "insufficient"
    assert assess(query, [source("报告截止日期为2月30日。")]).action == "insufficient"
    assert (
        assess("《数据结构》报告哪天截止？", [source("报告6月18日截止。", "《物理》")]).action
        == "insufficient"
    )
    assert assess("提交哪些报销材料？", []).action == "pass"
    assert assess("报告生成时间复杂度是多少？", []).action == "pass"
    assert assess("实验成功率占多少？", []).action == "pass"
    assert assess("报告需要交哪些材料？", [source("须提交源代码和报告。")]).action == "answer"


def test_uncertain_dates_are_not_final_and_missing_weights_change_search() -> None:
    query = "作业截止日期是哪天？"
    for sentence in ("上次作业截止日期为3月5日。", "作业截止时间暂定6月18日。"):
        assert assess(query, [source(sentence)]).action == "insufficient"
    grades = assess("期末成绩和平时成绩各占多少？", [])
    assert "%" in grades.follow_up and grades.missing == ("平时成绩", "期末成绩")
