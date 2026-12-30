from app.rag.embeddings import HashingEmbeddingProvider
from app.rag.evaluation import EvaluationCase
from app.rag.retrieval import Evidence
from scripts.course_baseline import run_group, supported


def test_wrong_section_and_unrelated_keyword_do_not_pass() -> None:
    case = EvaluationCase("x", "何时提交", ("通知",), ("周五",))
    wrong = Evidence("document_chunk", "1", "通知", "材料清单", 1, "1")
    other = Evidence("document_chunk", "2", "校历", "周五", 1, "2")
    assert not supported(case, [wrong, other])
    right = Evidence("document_chunk", "3", "通知", "周五提交", 1, "3")
    assert supported(case, [right])


def test_memory_index_uses_only_supplied_corpus() -> None:
    case = EvaluationCase("x", "实验报告", ("通知",), ("周五",))
    docs = [{"id": "n", "title": "通知", "content": "实验报告周五提交"}]
    report = run_group(HashingEmbeddingProvider(256), docs, [case], "dense")
    assert report["chunks"] == 1
    assert report["supported_count"] == 1
    assert report["fallback"] is False
