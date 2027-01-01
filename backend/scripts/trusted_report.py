"""离线汇总两组同题回放，不连接工作区或模型。"""

import csv
import json
from statistics import median

from scripts.trusted_course import DATABASE, GOLD, ROOT

PAIRS = {"X1", "X2", "X3", "X4", "X5", "X6", "DB1", "DB4"}


def summarize(rows: list[dict]) -> dict:
    positive = [r for r in rows if r["targets"]]
    negative = [r for r in rows if not r["targets"]]
    pairs = [r for r in positive if r["id"] in PAIRS]

    def passed(group):
        return f"{sum(r['correct'] for r in group)}/{len(group)}"

    found = sum(r["retrieved"] == r["targets"] for r in positive)
    return {
        "上下文要点齐全": f"{found}/{len(positive)}",
        "有答案题通过": passed(positive),
        "双主题通过": passed(pairs),
        "编译原理跨节通过": passed([r for r in pairs if r["id"].startswith("X")]),
        "无答案安全拒答": passed(negative),
        "有答案却拒答": f"{sum(r['refused'] for r in positive)}/{len(positive)}",
        "引用行可回查": f"{sum(r['valid'] for r in rows)}/{sum(r['claims'] for r in rows)}",
        "要点命中": f"{sum(r['covered'] for r in positive)}/{sum(r['targets'] for r in positive)}",
        "主检索重排次数": sum(bool(r["reranker"]) for r in rows),
        "模型调用次数": sum(r["usage"]["calls"] for r in rows),
        "已报告 Token": sum(r["usage"]["totalTokens"] for r in rows),
        "中位耗时 ms": median(r["ms"] for r in rows),
        "双主题中位耗时 ms": median(r["ms"] for r in pairs),
    }


def main():
    reports = [
        json.loads((ROOT / f"trusted-{mode}.json").read_text("utf8"))
        for mode in ("fixed", "adaptive")
    ]
    details = []
    expected = {**GOLD, **{k: v[1] for k, v in DATABASE.items()}}
    for report, mode in zip(reports, ["fixed", "adaptive"], strict=True):
        rows = report["rows"]
        if (
            report["mode"] != mode
            or report["model"] != reports[0]["model"]
            or len(rows) != len(expected)
            or {r["id"]: r["targets"] for r in rows} != {k: len(v) for k, v in expected.items()}
        ):
            raise ValueError("请先完成两组同模型、同题库的完整回放")
        for r in rows:
            details.append(
                [
                    mode,
                    r["id"],
                    r["targets"],
                    r["retrieved"],
                    r["covered"],
                    r["valid"],
                    r["claims"],
                    int(r["refused"]),
                    int(r["correct"]),
                    r["reranker"] or "-",
                    r["usage"]["calls"],
                    r["usage"]["totalTokens"],
                    r["ms"],
                ]
            )
    a, b = [summarize(report["rows"]) for report in reports]
    lines = [
        "| 指标 | 固定策略 | 自适应策略 |",
        "|---|---:|---:|",
        *(f"| {k} | {a[k]} | {b[k]} |" for k in a),
    ]
    print("\n".join(lines))
    with (ROOT / "trusted-comparison.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "策略",
                "题号",
                "参考要点",
                "上下文命中",
                "答案命中",
                "可回查行",
                "引用行",
                "拒答",
                "通过",
                "重排",
                "模型调用",
                "Token",
                "耗时毫秒",
            ]
        )
        writer.writerows(details)


if __name__ == "__main__":
    main()
