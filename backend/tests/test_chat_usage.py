import httpx

from app.application.configuration_service import ConfigurationService


def test_chat_usage_and_identity(client, monkeypatch):
    original = ConfigurationService.resolve_settings

    def settings(*args, **kw):
        return original(*args, **kw).model_copy(
            update={
                "llm_provider": "openai_compatible",
                "llm_model": "course-test",
                "llm_api_key": "mock",
            }
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", settings)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "用量"}).json()["id"]
    cid = client.post(
        "/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "课堂"}
    ).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    calls = []
    from contextlib import contextmanager

    @contextmanager
    def stream(self, method, url, **kwargs):
        calls.append(kwargs["json"])
        yield httpx.Response(
            200,
            request=httpx.Request("POST", url),
            text='data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'
            'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n\n'
            "data: [DONE]\n",
        )

    monkeypatch.setattr(httpx.Client, "stream", stream)
    client.post(path, json={"content": "你是什么模型？"})
    assert not calls
    client.post(path, json={"content": "解释 LR 分析", "chatMode": True})
    rows = client.get(path).json()["items"]
    assert "course-test" in rows[1]["content"]
    assert rows[1]["usage"]["totalTokens"] == 0
    assert rows[-1]["usage"]["totalTokens"] == 14 and rows[-1]["usage"]["calls"] == 1
    assert calls[0]["stream_options"]["include_usage"]
    assert not rows[-1]["citations"]
    client.post(path, json={"content": "不要带历史", "chatMode": True, "contextTurns": 0})
    assert [m["content"] for m in calls[-1]["messages"] if m["role"] == "user"] == ["不要带历史"]

    def send(turns):
        pref = "先举例，再讲公式"
        out = client.post(
            path,
            json={
                "content": "新的问题",
                "chatMode": True,
                "contextTurns": turns,
                "studyMemory": pref,
            },
        )
        assert "event: completed" in out.text
        data = client.get(path).json()["items"]
        assert pref not in str(data)
        assert data[-1]["contextInfo"]["memoryUsed"] == bool(turns)
        assert data[-1]["contextInfo"]["turns"] == turns
        supplied = [m for m in calls[-1]["messages"] if pref in m["content"]]
        assert len(supplied) == int(bool(turns))
        if supplied:
            assert supplied[0]["role"] == "user"

    send(1)
    send(0)


def configure_live_model(monkeypatch):
    from app.core.config import get_settings
    from app.core.database import SessionLocal, set_workspace_scope

    wid = get_settings().default_workspace_id
    with SessionLocal() as session:
        set_workspace_scope(session, wid)
        config = ConfigurationService().resolve_settings(session, workspace_id=wid)
    assert config.llm_provider == "openai_compatible"
    original = ConfigurationService.resolve_settings

    def synthetic(self, *args, **kwargs):
        return original(self, *args, **kwargs).model_copy(
            update={
                key: getattr(config, key)
                for key in ("llm_model", "llm_provider", "llm_base_url", "llm_api_key")
            }
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", synthetic)


def test_live_synthetic_chat(client, monkeypatch):
    import json
    import os

    import pytest

    if os.environ.get("RAG_PHASE6_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    from scripts.course_baseline import ROOT

    configure_live_model(monkeypatch)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "课堂演示"}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "DFA"}).json()[
        "id"
    ]
    path = f"/api/v1/conversations/{cid}/messages"
    records = []
    for query in [
        "本题编号为 PX47。请用表格和状态图演示 DFA 的转移 I0 经 S 到 I1，经 T 到 I2，"
        "经 a 到 I3，I1 经分号到 I4，I4 经 T 到 I5，经 a 到 I3。仅输出表格和图。",
        "上一题的编号是什么？仅输出编号。",
    ]:
        response = client.post(path, json={"content": query, "chatMode": True, "contextTurns": 3})
        assert "event: completed" in response.text
        message = client.get(path).json()["items"][-1]
        assert message["usage"]["totalTokens"] > 0
        records.append(
            {
                "query": query,
                "content": message["content"],
                "usage": message["usage"],
                "model": message["modelName"],
            }
        )
    (ROOT / "live-dialogue.json").write_text(
        json.dumps(records, ensure_ascii=False, indent=2) + "\n", "utf8"
    )
    assert "graph-json" in records[0]["content"]
    assert "PX47" in records[1]["content"]


def test_live_plan_followup(client, monkeypatch):
    import os

    import pytest

    if os.environ.get("RAG_PHASE7_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")

    configure_live_model(monkeypatch)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "计划验证"}).json()["id"]
    cid = client.post(
        "/api/v1/conversations", json={"knowledgeBaseId": kb, "title": "计划测试"}
    ).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    for question in [
        "/复习计划 5 34",
        "根据刚才的计划，按我的偏好回复总时长（阿拉伯数字加分钟），不用解释。",
    ]:
        response = client.post(
            path,
            json={
                "content": question,
                "chatMode": True,
                "contextTurns": 1,
                "studyMemory": "请始终以小组代号 ZK82 开头。",
            },
        )
        assert "event: completed" in response.text
    rows = client.get(path).json()["items"]
    assert rows[1]["usage"]["calls"] == 0
    result = rows[-1]
    print(result["modelName"], result["usage"], result["contextInfo"], result["content"][:80])
    assert "170" in result["content"] and "ZK82" in result["content"]
    assert result["contextInfo"] == {"turns": 1, "memoryUsed": True, "tool": None}


def test_live_unified(client, monkeypatch):
    import json
    import os

    import pytest

    from scripts.course_baseline import ROOT

    if os.environ.get("RAG_PHASE8_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    configure_live_model(monkeypatch)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "交互测试"}).json()["id"]
    samples = []
    for question, effort in [
        (
            "请用交互式图表展示某学生六个月的数学成绩，分别为 65、72、68、85、91、96 分，"
            "分析变化趋势，再出两道可以直接点击作答的选择题。",
            "low",
        ),
        ("先统计本周的提问量，再给我制定六天复习计划，每天半小时。", "high"),
    ]:
        cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb}).json()["id"]
        path = f"/api/v1/conversations/{cid}/messages"
        r = client.post(
            path, json={"content": question, "sourceMode": "auto", "reasoningEffort": effort}
        )
        row = client.get(path).json()["items"][-1]
        print(
            "RESULT",
            effort,
            row["state"],
            row["answerSource"],
            row["usage"],
            row["planSteps"],
            flush=True,
        )
        assert "event: completed" in r.text
        samples.append(
            {
                k: row[k]
                for k in (
                    "answerSource",
                    "usage",
                    "planSteps",
                    "content",
                    "modelName",
                    "reasoningEffort",
                )
            }
            | {"question": question}
        )
    (ROOT / "live-unified.json").write_text(
        json.dumps(samples, ensure_ascii=False, indent=2) + "\n", "utf8"
    )
    assert samples[0]["content"].count('"quiz"') == 2
    assert samples[1]["planSteps"] == ["study_activity", "review_plan"]


def test_live_notebook(client, monkeypatch):
    import os

    import pytest

    if os.getenv("RAG_PHASE9_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    configure_live_model(monkeypatch)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "合成笔记验证"}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb}).json()["id"]
    path = f"/api/v1/conversations/{cid}"
    for query in ["/复习计划 5 34", "先统计本周提问量，再给我制定3天复习计划，每天20分钟"]:
        client.post(path + "/messages", json={"sourceMode": "auto", "content": query})
    result = client.get(path + "/messages").json()["items"][-1]
    print(result["planSteps"], result["usage"])
    draft = client.post(path + "/study-note", json={"useModel": True}).json()
    print(draft["title"], draft["usage"], draft["trace"])
    assert len(draft["cards"]) == 2 and draft["usage"]["calls"] >= 1
    assert "0 轮模型提炼" not in draft["content"]
    assert result["planSteps"] == ["study_activity", "review_plan"]


def test_live_variant_quiz(client, monkeypatch):
    """校验前端合成错题生成的提示词在真实网关上返回可交互的变式。"""
    import json
    import os
    import re
    import subprocess
    from pathlib import Path

    import pytest

    if os.getenv("RAG_PHASE10_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    configure_live_model(monkeypatch)
    prompt = subprocess.check_output(
        [
            "node",
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            """import {makeQuiz,apply,variantPrompt} from './src/learning.ts'
const q=makeQuiz("三周阅读","第二周到第三周变化了多少？",
 ["增加3页","减少3页","没有变化"],1,"18-15=3","第1周12页，第2周18页，第3周15页")
console.log(variantPrompt(apply([],q,1,new Date(),0)[0]))""",
        ],
        cwd=Path(__file__).resolve().parents[2] / "frontend",
        encoding="utf-8",
    )
    kb = client.post("/api/v1/knowledge-bases", json={"name": "变式题验证"}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb}).json()["id"]
    path = f"/api/v1/conversations/{cid}/messages"
    client.post(path, json={"content": prompt, "sourceMode": "auto"})
    result = client.get(path).json()["items"][-1]
    blocks = [
        item
        for match in re.findall(
            r"(?:~~~|\x60{3})ui-json\s*(.*?)(?:~~~|\x60{3})", result["content"], re.S
        )
        for item in json.loads(match)["blocks"]
        if item["type"] == "quiz"
    ]
    print(result["modelName"], result["usage"], [b["question"] for b in blocks])
    assert len(blocks) == 2
    for b in blocks:
        assert 0 <= b["answer"] < len(b["options"]) and b["explanation"]


def test_live_tutor(client, monkeypatch):
    import os

    import pytest

    if os.getenv("RAG_PHASE11_LIVE") != "yes":
        pytest.skip("paid live gateway disabled")
    configure_live_model(monkeypatch)
    kb = client.post("/api/v1/knowledge-bases", json={"name": "合成教学测试"}).json()["id"]
    result = client.post(
        f"/api/v1/knowledge-bases/{kb}/tutor",
        json={"topic": "分类器的精确率与召回率", "focus": "混淆分母", "strategy": "repair"},
    ).json()
    print(result)
    assert result["usage"]["calls"] == 1 and result["source"] is None
    assert result["quiz"]["type"] == "quiz"
