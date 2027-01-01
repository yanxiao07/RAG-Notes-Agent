"""逐题检查回放完整性，将模型用量与语义评审分别导出。"""

import csv
import json

from scripts.course_baseline import ROOT
from scripts.trusted_course import DATABASE, GOLD


def read(name):
    return json.loads((ROOT / f"{name}.json").read_text("utf8"))


def main():
    reports = [read(name) for name in ("trusted-adaptive", "trusted-synthesis", "trusted-budget")]
    rows = []
    expected = set(GOLD) | set(DATABASE)
    for label, report in zip(("原句", "综合", "限额综合"), reports, strict=True):
        cases = report["rows"]
        if (
            report["model"] != reports[0]["model"]
            or len(cases) != len(expected)
            or {r["id"] for r in cases} != expected
        ):
            raise ValueError("课程题不全或模型不同")
        for r in cases:
            u = r["usage"]
            if u["calls"] != u["reported"]:
                raise ValueError("网关用量缺失")
            rows.append(
                [
                    label,
                    r["id"],
                    int(bool(r["claims"])),
                    int(r["refused"]),
                    int(not r.get("verified", True)),
                    u["calls"],
                    u["inputTokens"],
                    u["outputTokens"],
                    u["totalTokens"],
                    r["ms"],
                ]
            )
        print(
            label,
            "输入/输出/合计",
            *[
                sum(r["usage"][key] for r in cases)
                for key in ("inputTokens", "outputTokens", "totalTokens")
            ],
            "正例有引用",
            sum(bool(r["claims"]) for r in cases if r["targets"]),
            "无答案拒答",
            sum(r["refused"] for r in cases if not r["targets"]),
        )
    with (ROOT / "synthesis-cost.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            [
                "策略",
                "题号",
                "有引用",
                "拒答",
                "核验异常",
                "调用次数",
                "输入",
                "输出",
                "总量",
                "耗时毫秒",
            ]
        )
        writer.writerows(rows)
    fixture = read("semantic-holdout")
    for name in ("semantic-unbounded", "semantic-results"):
        data = read(name)
        results = data["rows"]
        if data["model"] != reports[0]["model"] or [r["question"] for r in results] != [
            q[0] for q in fixture
        ]:
            raise ValueError("语义测试未对齐")
        print(
            name,
            "忠实/完整/拒答",
            *[sum(r.get(k, False) for r in results) for k in ("faithful", "complete", "abstained")],
            "生成/评审",
            *[sum(r[k]["totalTokens"] for r in results) for k in ("generation", "judge")],
        )


if __name__ == "__main__":
    main()
