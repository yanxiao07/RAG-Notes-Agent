"""生成与语义评审分别计量，只使用冻结的合成材料。"""

import argparse
import json

from pydantic import BaseModel, ConfigDict

from app.agent.grounded import facets, select_quotes
from app.agent.structured import structured
from app.application.configuration_service import ConfigurationService
from app.core.chat_usage import Usage, current_usage
from app.core.config import get_settings
from app.core.database import SessionLocal, set_workspace_scope
from app.rag.retrieval import Evidence
from scripts.course_baseline import ROOT


class Assessment(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    faithful: bool
    complete: bool
    reason: str


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.parse_args()
    wid = get_settings().default_workspace_id
    with SessionLocal() as session:
        set_workspace_scope(session, wid)
        cfg = ConfigurationService().resolve_settings(session, workspace_id=wid)
    if not cfg.llm_api_key or cfg.llm_provider != "openai_compatible" or not cfg.synthesis_enabled:
        raise ValueError("请配置问答与综合生成")
    rows = []
    for q, a, b, expected in json.loads((ROOT / "semantic-holdout.json").read_text("utf8")):
        hits = [
            Evidence("note", str(i), "课程", t, 1, f"note:{i}") for i, t in enumerate([a, b], 1)
        ]
        gen, judge = Usage(), Usage()
        token = current_usage.set(gen)
        try:
            answer, _ = select_quotes(q, facets(q), hits, cfg, "auto")
            if "核验未完成" in answer:
                raise ValueError("核验异常")
            result = {}
            if expected:
                current_usage.set(judge)
                result = structured(
                    cfg,
                    [
                        {
                            "role": "system",
                            "content": (
                                "独立阅卷。仅当有实质回答且每项断言均由所标编号原文蕴含才算faithful。"
                                "complete要求覆盖参考要点、无错误。拒答均为false。"
                                "返回JSON含两个布尔值faithful、complete及简短字符串reason。"
                            ),
                        },
                        {
                            "role": "user",
                            "content": json.dumps(
                                dict(
                                    question=q,
                                    sources={1: a, 2: b},
                                    answer=answer,
                                    reference=expected,
                                ),
                                ensure_ascii=False,
                            ),
                        },
                    ],
                    Assessment,
                    max_tokens=800,
                ).model_dump()
            else:
                result["abstained"] = answer == "现有资料证据不足，无法确认该问题的答案。"
        finally:
            current_usage.reset(token)
        rows.append(
            dict(question=q, answer=answer, **result, generation=gen.result(), judge=judge.result())
        )
        print(len(rows), result, flush=True)
    (ROOT / "semantic-results.json").write_text(
        json.dumps(dict(model=cfg.llm_model, rows=rows), ensure_ascii=False, indent=2) + "\n",
        encoding="utf8",
    )


if __name__ == "__main__":
    main()
