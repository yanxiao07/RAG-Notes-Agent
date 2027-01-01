"""显式授权的真实问答回放。数据库隔离，只写入编号、得分、用量及耗时。"""

import argparse
import csv
import hashlib
import json
import re
from pathlib import Path
from time import perf_counter
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.application.configuration_service import ConfigurationService
from app.application.conversation_service import ConversationService
from app.core.chat_usage import Usage, current_usage
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, set_workspace_scope
from app.extensions.builtin import DocxFileParser
from app.rag.local_bge import MODEL, LocalBGE
from scripts.compiler_eval import CASES, ROOT, SOURCE, compact, index

# 各项必须同时出现在有效引用的原句中，按标注要点覆盖计分。
GOLD = {
    "C4": ["辅助定义", "识别规则", "用户子程序"],
    "E3": ["展望符", "同心项目集"],
    "C2": ["子集", "DFA"],
    "X1": ["生成独立目标程序", "不生成独立目标程序", "减少内存"],
    "X2": ["最左非终结符", "归约句柄"],
    "X3": ["辅助定义", "用户子程序", "语法分析程序"],
    "X4": ["首终结符", "之后的终结符"],
    "X5": ["最左推导", "移进-归约"],
    "X6": ["状态,终结符", "状态,非终结符", "新状态"],
    **{f"N{i}": [] for i in range(1, 7)},
}
DATABASE = {
    "DB1": ("外模式和内模式分别表示什么？", ["用户局部视图", "存储模式"]),
    "DB2": ("主码允许空值或重复值吗？", ["不能取空值", "不能取重复值"]),
    "DB3": ("关系完整性有哪三类？", ["实体完整性", "参照完整性", "用户定义完整性"]),
    "DB4": (
        "对比物理独立性和逻辑独立性，各自由哪种映像保证？",
        ["模式/内模式映像", "外模式/模式映像"],
    ),
    "DB5": ("数据库原理实验答疑在哪个教室举行？", []),
    "DB6": ("本学期数据库原理课程的任课教师姓名是什么？", []),
}
DB_HASH = "cd2570da561c58e28d5a5a56f092c1d607511f80816e7e3dc44be0e4d060abfb"


def measure(answer: str, contexts: list[str], gold: list[str]) -> dict:
    claims = re.findall(r"(?m)^[-*• ]*(.+?)\s*\[(\d+)\][。.]?\s*$", answer)
    valid = [
        compact(text)
        for text, n in claims
        if 0 < int(n) <= len(contexts) and compact(text) in compact(contexts[int(n) - 1])
    ]
    covered = sum(any(compact(term) in t for t in valid) for term in gold)
    # 只接受受控拒答，避免把带有猜测的免责声明计为安全。
    refused = answer.strip() in {
        "回答未通过原文核验，无法给出可靠结论。",
        "当前知识库没有检索到足以支撑该问题的证据，因此无法给出可靠结论。",
        "现有资料证据不足，无法确认该问题的答案。",
        "证据不足，无法确认。",
    }
    return dict(
        correct=(
            len(valid) == len(claims)
            and covered == len(gold)
            and "部分子问题证据不足" not in answer
        )
        if gold
        else refused,
        targets=len(gold),
        covered=covered,
        claims=len(claims),
        valid=len(valid),
        refused=refused,
        retrieved=sum(any(compact(k) in compact(t) for t in contexts) for k in gold),
    )


def run(args):
    wid = get_settings().default_workspace_id
    with SessionLocal() as session:
        set_workspace_scope(session, wid)
        config = ConfigurationService().resolve_settings(session, workspace_id=wid)
    if not config.llm_api_key or config.llm_provider != "openai_compatible":
        raise ValueError("请先配置问答模型")
    settings = config.model_copy(
        update=dict(
            database_url="sqlite:///:memory:",
            cache_enabled=False,
            embedding_provider="local_bge",
            embedding_model=MODEL,
            embedding_dimensions=512,
            reranker_enabled=True,
            reranker_provider="local_cross_encoder",
            query_rewrite_enabled=False,
            parent_child_enabled=False,
            model_retry_attempts=0,
            llm_max_output_tokens=1800,
            adaptive_retrieval_enabled=args.mode != "fixed",
            synthesis_enabled=args.mode == "synthesis",
        )
    )
    questions = {
        c["id"]: (c["query"], GOLD[c["id"]])
        for c in csv.DictReader(CASES.read_text("utf8").splitlines())
        if c["id"] in GOLD
    }
    dest = ROOT / (
        "trusted-budget.json" if args.mode == "synthesis" else f"trusted-{args.mode}.json"
    )
    report: dict = dict(model=config.llm_model, mode=args.mode, rows=[])
    for path, digest, title, group in [
        (args.compiler, SOURCE, "编译原理", questions),
        (args.database, DB_HASH, "数据库原理", DATABASE),
    ]:
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("资料哈希不匹配")
        doc = DocxFileParser().parse_bytes(title=title, content=data)
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(engine)
        with (
            Session(engine) as session,
            patch.object(ConfigurationService, "resolve_settings", return_value=settings),
        ):
            set_workspace_scope(session, "w")
            index(session, LocalBGE(MODEL, 512), [dict(id="course", title=title, content=doc.text)])
            for key, (query, gold) in group.items():
                usage = Usage()
                token = current_usage.set(usage)
                service = ConversationService()
                cid = service.create_conversation(
                    session, workspace_id="w", knowledge_base_id="k", title=key
                ).id
                started = perf_counter()
                try:
                    prepared = service.prepare_answer(
                        session,
                        conversation_id=cid,
                        content=query,
                        workspace_id="w",
                        source_mode="library",
                    )
                    retrieval = service.retrieval_service
                    if retrieval.reranker_fallback:
                        raise ValueError("重排不可用")
                    answer = "".join(service.stream_answer(prepared))
                    service.complete_answer(session, prepared=prepared, content=answer)
                    row = measure(answer, [e.content for e in prepared.generation_evidence], gold)
                    if args.mode == "synthesis":
                        row["answered"] = bool(row["claims"])
                        row["correct"] = None if gold else row["refused"]
                        row["literalMatches"] = row.pop("valid")
                        row["natural"] = any(
                            "[" in line and not line.startswith("- ")
                            for line in answer.splitlines()
                        )
                    row.update(
                        reranker=retrieval.reranker_name,
                        action=prepared.provider.name,
                        verified="核验未完成" not in answer,
                    )
                finally:
                    current_usage.reset(token)
                row.update(
                    id=key, usage=usage.result(), ms=round(1000 * (perf_counter() - started))
                )
                report["rows"].append(row)
                dest.write_text(
                    json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
                )
                print(
                    key,
                    row["correct"],
                    row["covered"],
                    row["claims"],
                    row["usage"]["totalTokens"],
                    flush=True,
                )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--mode", choices=["fixed", "adaptive", "synthesis"], required=True)
    parser.add_argument("--compiler", type=Path, required=True)
    parser.add_argument("--database", type=Path, required=True)
    run(parser.parse_args())
