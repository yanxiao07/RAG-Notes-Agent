"""将合成课程回放结果转换成可离线浏览的单页报告。"""

import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "evaluations"


def render() -> str:
    cases = ROOT / "course-verification-cases.json"
    report = json.loads((ROOT / "course-verification-service.json").read_text("utf8"))
    if report["sha256"] != hashlib.sha256(cases.read_bytes()).hexdigest():
        raise ValueError("开发集已变更，请先重新运行 --service 回放。")
    report["cases"] = json.loads(cases.read_text("utf-8-sig"))
    data = json.dumps(report, ensure_ascii=False).replace("<", "\\u003c")
    template = Path(__file__).with_suffix(".html").read_text("utf8")
    return template.replace("/*REPORT*/", data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.parse_args().output.write_text(render(), "utf8")
