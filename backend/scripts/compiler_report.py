"""仅使用匿名化的逐题排名生成答辩报告，无需原始课程资料或模型。"""

import argparse
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "evaluations"
LABELS = {
    "keyword": "关键词",
    "dense": "BGE 向量",
    "hybrid": "混合 RRF",
    "rule": "混合 + 规则",
    "cross": "混合 + 交叉编码器",
}


def render(target: Path):
    cases = (ROOT / "compiler-cases.csv").read_bytes().replace(b"\r\n", b"\n")
    questions = list(csv.DictReader(cases.decode("utf-8-sig").splitlines()))
    runs = [
        json.loads((ROOT / f"compiler-{name}.json").read_text("utf8"))
        for name in ["before", "intermediate", "after"]
    ]
    for field in ("source_sha256", "model", "revision", "reranker"):
        if any(r[field] != runs[0][field] for r in runs[1:]):
            raise ValueError(f"实验条件变化 {field}")
    lines = []
    for run in runs:
        if run["cases_sha256"] != hashlib.sha256(cases).hexdigest():
            raise ValueError("题集已变化")
        for key, label in LABELS.items():
            for q, r in zip(questions, run["results"][key], strict=True):
                if q["id"] != r["id"] or len(q["paragraphs"].split()) != len(r["ranks"]):
                    raise ValueError("题目与结果不匹配")
                ranks = r["ranks"]
                lines.append(
                    [
                        run["chunker"],
                        q["id"],
                        q["kind"],
                        q["query"],
                        label,
                        q["paragraphs"],
                        " / ".join(str(n) if n else "未入池" for n in ranks),
                        sum(0 < n <= 5 for n in ranks) / len(ranks) if ranks else "",
                        max((1 / n for n in ranks if 0 < n <= 5), default=0) if ranks else "",
                        "放行" if r["allow"] else "拦截",
                        r["ms"],
                        " ".join(map(str, r["order"])),
                    ]
                )
    target.mkdir(parents=True, exist_ok=True)
    with (target / "compiler-details.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "切块器",
                "题号",
                "类型",
                "问题",
                "方案",
                "参照段落",
                "各段首现名次",
                "Recall@5",
                "RR@5",
                "证据门禁",
                "检索与排序毫秒",
                "切块编号",
            ]
        )
        writer.writerows(lines)
    data = json.dumps(
        dict(runs=runs, questions=questions, labels=LABELS), ensure_ascii=False
    ).replace("<", "\\u003c")
    template = Path(__file__).with_suffix(".html").read_text("utf8")
    (target / "compiler-report.html").write_text(
        template.replace('{ "report_placeholder": true }', data), "utf8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path)
    render(parser.parse_args().target)
