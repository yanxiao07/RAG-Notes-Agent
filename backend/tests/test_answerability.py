"""检索后证据支持门的边界测试。"""

from app.rag.answerability import RetrievalAnswerabilityGate
from app.rag.retrieval import Evidence


def evidence(content: str) -> Evidence:
    return Evidence(
        source_type="document_chunk",
        source_id="chunk",
        title="企业制度",
        content=content,
        score=0.9,
        locator="document:doc:chunk:1",
    )


def test_answerability_gate_rejects_unrelated_local_candidates() -> None:
    decision = RetrievalAnswerabilityGate.decide(
        query="量子计算实验室的纠错码采购编号是什么？",
        evidences=[evidence("员工年假与远程办公管理制度")],
        enabled=True,
        query_profile="local",
    )

    assert decision.is_answerable is False
    assert decision.reason == "no_lexical_support"


def test_answerability_gate_preserves_supported_and_graph_candidates() -> None:
    supported = RetrievalAnswerabilityGate.decide(
        query="工作满一年有几天带薪年假？",
        evidences=[evidence("员工工作满一年享有五个工作日带薪年假")],
        enabled=True,
        query_profile="local",
    )
    graph = RetrievalAnswerabilityGate.decide(
        query="A 如何影响 B？",
        evidences=[evidence("中间实体 C 的关系证据")],
        enabled=True,
        query_profile="multi_hop",
    )

    assert supported.is_answerable is True
    assert supported.reason == "lexical_support"
    assert graph.is_answerable is True
    assert graph.reason == "graph_profile_exempt"


def test_explicit_time_questions_require_time_in_relevant_body() -> None:
    def accepts(query: str, *texts: str) -> bool:
        return RetrievalAnswerabilityGate.decide(
            query=query, evidences=[evidence(t) for t in texts], enabled=True, query_profile="local"
        ).is_answerable

    query = "梯度下降由谁在哪一年提出？"
    assert not accepts(query, "梯度下降用于优化模型参数。", "学校成立于1998年。")
    assert accepts(query, "梯度下降由柯西于1847年提出。")
    assert accepts(query, "梯度下降提出时间为一八四七年。")
    assert not accepts("课程报告几月几日截止？", "课程报告应包含实验结果。")
    assert accepts("课程报告几月几日截止？", "课程报告截止日期为6月18日。")
    assert accepts("课程报告几月几日截止？", "课程报告须于2026-06-18前提交。")


def test_numeric_questions_require_a_value_not_section_labels():
    def accepts(q: str, text: str) -> bool:
        return RetrievalAnswerabilityGate.decide(
            query=q, evidences=[evidence(text)], enabled=True, query_profile="local"
        ).is_answerable

    assert not accepts("课程考核几月几号？", "1.2 课程考核，练习 3-4，占 1/2。")
    assert accepts("课程考核几月几号？", "课程考核日期为 6/18。")
    assert not accepts("作业占百分之几？", "作业 1 共 50 题。")
    assert accepts("作业占百分之几？", "作业占百分之三十。")
    assert accepts("作业占百分之几？", "作业占 30%。")
    assert not accepts("软件包的版本号是多少？", "软件包安装方法见 2.1 节。")
    assert accepts("软件包的版本号是多少？", "软件包版本为 2.1。")
    assert accepts("软件包的版本号是多少？", "软件包 v2.1.3")
    assert accepts("版本号是什么概念？", "版本号代表软件的发行标识。")
