from scripts.compiler_eval import score, summary


def test_ranks_count_distinct_evidence_not_document_or_duplicates():
    assert score(["ab", "ab", "cd"], ["ab", "cd"]) == [1, 3]
    assert score(["other", "a b"], ["ab", "cd"]) == [2, 0]
    assert score(["other"], []) == []
    assert score(["one", "two"], ["onetwo"]) == [0]


def test_metrics_separate_unanswerable_and_partial_results():
    rows = [
        dict(ranks=[1, 9], allow=True, ms=1),
        dict(ranks=[2], allow=False, ms=3),
        dict(ranks=[], allow=False, ms=100),
    ]
    stats = summary(rows)
    assert stats["recall5"] == 0.75 and stats["recall15"] == 1
    assert stats["top1"] == 0.5 and stats["mrr5"] == 0.75
    assert stats["complete5"] == 1 and stats["passed_complete5"] == 0
    assert stats["refused"] == stats["false_reject"] == 1
    assert stats["median_ms"] == 3 and stats["p95_ms"] == 100


def test_saved_course_reports_recompute_and_export(tmp_path):
    import csv
    import json

    from scripts.compiler_report import LABELS, ROOT, render

    for label in ["before", "intermediate", "after"]:
        data = json.loads((ROOT / f"compiler-{label}.json").read_text(encoding="utf8"))
        assert not data["missing"]
        assert set(data["results"]) == set(LABELS)
        for name, rows in data["results"].items():
            assert summary(rows) == data["summary"][name]
            if name in ("rule", "cross"):
                for a, b in zip(rows, data["results"]["hybrid"], strict=True):
                    assert sorted(a["order"]) == sorted(b["order"])
    render(tmp_path)
    assert "report_placeholder" not in (tmp_path / "compiler-report.html").read_text("utf8")
    with (tmp_path / "compiler-details.csv").open(encoding="utf-8-sig") as stream:
        assert len(list(csv.DictReader(stream))) == 540
