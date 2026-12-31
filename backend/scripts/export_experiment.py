"""将冻结评测结果投影到前端，只发布合成题和统计数据。"""

import json
from pathlib import Path

from scripts.course_baseline import ROOT


def main() -> None:
    report = json.loads((ROOT / "phase6.json").read_text("utf8"))
    checks = json.loads((ROOT / "phase6-check.json").read_text("utf8"))
    if report["sha256"]["course-verification-cases.json"] != checks["sha256"]:
        raise ValueError("case set mismatch")
    report["checks"] = {"count": checks["case_count"], "passed": checks["passed"]}
    for row in report["rows"]:
        row["results"] = {name: data["titles"] for name, data in row["results"].items()}
    (Path(__file__).resolve().parents[2] / "frontend/src/experiment.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf8"
    )


if __name__ == "__main__":
    main()
