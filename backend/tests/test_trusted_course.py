from scripts.trusted_course import measure


def test_missing_or_misplaced_quote_is_not_a_correct_answer():
    gold = ["alpha", "beta"]
    assert not measure("alpha [2]", ["alpha", "beta"], gold)["correct"]
    partial = measure("alpha [1]", ["alpha", "beta"], gold)
    assert partial["covered"] == 1 and not partial["correct"]
    assert measure("alpha [1]\nbeta [2]", ["alpha", "beta"], gold)["correct"]
    assert not measure("没有引用的猜测", [], [])["correct"]
    assert measure("证据不足，无法确认。", [], [])["correct"]
    assert not measure("无法确认，但猜测是五月。", [], [])["correct"]


def test_compound_parts_preserve_identifiers():
    from app.agent.grounded import facets

    assert facets("概述 FIRST 和 FOLLOW 收集什么？") == ["FIRST", "FOLLOW"]
    assert facets("对比 LL(1) 的扫描方式与 LR 分析器的推导方向。") == ["LL(1)", "LR"]
    assert facets("分别介绍主键与外键的作用") == ["主键", "外键"]
    assert not facets("NFA 转成 DFA 如何操作？")
    assert not facets("课程设计什么时候截止？")


def test_ids_cannot_generate_unseen_text_or_fake_support(monkeypatch):
    from app.agent import grounded
    from app.core.config import Settings
    from app.rag.retrieval import Evidence

    hits = [Evidence("note", "a", "笔记", "主题甲是一个例子。主题乙未介绍。", 1, "note:a")]

    def pick(*args, **kwargs):
        return grounded.Selection(groups=[[1], [999]])

    monkeypatch.setattr(grounded, "structured", pick)
    answer, cells = grounded.select_quotes(
        "比较主题甲与主题乙", ["主题甲", "主题乙"], hits, Settings(), "auto"
    )
    assert "核验未完成" in answer and not cells
    monkeypatch.setattr(
        grounded, "structured", lambda *args, **kwargs: grounded.Selection(groups=[[1], []])
    )
    answer, cells = grounded.select_quotes(
        "比较主题甲与主题乙", ["主题甲", "主题乙"], hits, Settings(), "auto"
    )
    assert "主题甲是一个例子" in answer and "[1]" in answer
    assert "证据不足" in answer and "999" not in answer
    assert cells[1]["state"] == "missing"


def test_followup_budget_and_duplicate_sources(monkeypatch):
    from app.agent import course_review, grounded
    from app.core.config import Settings
    from app.rag.retrieval import Evidence

    a = Evidence("note", "a", "笔记", "主题甲指代甲。", 1, "note:a")
    b = Evidence("note", "b", "笔记", "主题乙指代乙。", 1, "note:b")
    query = "比较主题甲与主题乙"
    calls = []

    def search(q):
        calls.append(q)
        return [a] if q == query else [a, b]

    def select(settings, messages, schema, **kwargs):
        import json

        passages = json.loads(messages[1]["content"])["passages"]
        return grounded.Selection(groups=[[1], [2] if len(passages.splitlines()) > 1 else []])

    monkeypatch.setattr(grounded, "structured", select)
    result = course_review.review(query, search, Settings(agentic_rag_max_steps=2), adaptive=True)
    assert calls == [query, "主题甲"]
    assert result.coverage and result.coverage["newSources"] == 1
    assert [e.locator for e in result.supplied] == [a.locator, b.locator]
    calls.clear()
    result = course_review.review(query, search, Settings(agentic_rag_max_steps=1), adaptive=True)
    assert calls == [query] and result.answer and "部分子问题" in result.answer
    calls.clear()
    assert course_review.review(query, search, Settings()).action == "pass"
    assert calls == [query]


def test_gateway_error_is_not_a_refusal(monkeypatch):
    from app.agent import grounded
    from app.core.config import Settings
    from app.rag.retrieval import Evidence

    def invalid(*args, **kwargs):
        raise ValueError("private diagnostic")

    monkeypatch.setattr(grounded, "structured", invalid)
    item = Evidence("note", "a", "笔记", "主题甲指代甲。", 1, "note:a")
    answer, cells = grounded.select_quotes("主题甲", [], [item], Settings(), "auto")
    assert not cells and "核验未完成" in answer and "private" not in answer
    assert not measure(answer, [item.content], [])["correct"]


def test_selection_skips_truncated_claims_but_keeps_short_evidence():
    from app.rag.context_budget import EvidenceBudgetBuilder
    from app.rag.retrieval import Evidence

    large = Evidence("note", "a", "长文", "很长的条件" * 300, 1, "note:a")
    short = Evidence("note", "b", "短文", "完整结论。", 1, "note:b")
    items, stats = EvidenceBudgetBuilder(max_tokens=256).build(
        [large, short], allow_truncation=False
    )
    assert items == [short] and stats.truncated_count == 0


def test_focused_definition_precedes_incidental_mentions(monkeypatch):
    from app.agent import course_review
    from app.core.config import Settings
    from app.rag.retrieval import Evidence

    def item(n, text):
        return Evidence("note", str(n), "笔记", text, 1, f"note:{n}")

    main = [item(i, "提到了 ALPHA 和 BETA。" * 8) for i in range(6)]
    definition = item(9, "BETA 是第二个指标。")

    def search(q):
        return main[:3] + [definition] if q == "BETA" else main

    monkeypatch.setattr(course_review, "select_quotes", lambda *args: ("", []))
    result = course_review.review(
        "比较 ALPHA 与 BETA", search, Settings(agentic_rag_token_budget=512), adaptive=True
    )
    assert definition in result.supplied
