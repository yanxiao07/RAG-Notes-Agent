from app.agent import grounded
from app.core.config import Settings
from app.rag.retrieval import Evidence


def test_verified_paraphrase_and_fallback(monkeypatch):
    hits = [Evidence("note", "1", "资料", "雨天关闭操场。", 1, "note:1")]
    for draft, verdict, expected in [
        ("下雨时操场关闭", True, "下雨时操场关闭"),
        ("雨天操场照常开放", False, "雨天关闭操场"),
        ("关闭3天", True, "雨天关闭操场"),
        ("关闭[9]", True, "雨天关闭操场"),
    ]:

        def fake(settings, messages, schema, draft=draft, verdict=verdict, **kwargs):
            if schema is grounded.Selection:
                return schema(groups=[[1]], summaries=[draft])
            return schema(supported=verdict)

        monkeypatch.setattr(grounded, "structured", fake)
        answer, _ = grounded.select_quotes("雨天操场开放吗", [], hits, Settings(), "auto")
        assert expected + " [1]" in answer


def test_shortlist_prefers_relevant_sentence_within_budget():
    from app.rag.context_budget import estimate_tokens

    rows = [(1, "无关的讲义材料" * 12), (2, "索引可以加速查找"), (3, "其他课程说明" * 10)]
    selected = grounded.shortlist("索引如何加速查找", rows, 40)
    assert selected == [rows[1]]
    assert sum(estimate_tokens(line) for _, line in selected) <= 40


def test_bad_group_count_retries_once_without_fabricating_sources(monkeypatch):
    hits = [Evidence("note", "1", "资料", "操场雨天关闭。篮球馆照常开放。", 1, "note:1")]
    attempts = iter([[[1]], [[1], [2]]])

    def fake(settings, messages, schema, **kwargs):
        return schema(groups=next(attempts))

    monkeypatch.setattr(grounded, "structured", fake)
    answer, _ = grounded.select_quotes(
        "操场和篮球馆开放吗", ["操场", "篮球馆"], hits, Settings(), "auto"
    )
    assert "操场雨天关闭" in answer and "篮球馆照常开放" in answer


def test_summary_keeps_original_snapshot_positions(monkeypatch):
    from app.agent.course_review import review

    hits = [Evidence("note", "1", "公告", "无关信息。雨天关闭操场。", 1, "note:1")]

    def fake(settings, messages, schema, **kwargs):
        if schema is grounded.Selection:
            return schema(groups=[[2]], summaries=["下雨时操场关闭"])
        return schema(supported=True)

    monkeypatch.setattr(grounded, "structured", fake)
    result = review("雨天操场开放吗", lambda q: hits, Settings(), adaptive=True)
    assert result.positions == {"1": [1]}
