import json


def thread(client, name):
    kb = client.post("/api/v1/knowledge-bases", json={"name": name}).json()["id"]
    cid = client.post("/api/v1/conversations", json={"knowledgeBaseId": kb, "title": name}).json()[
        "id"
    ]
    return f"/api/v1/conversations/{cid}/messages"


def ask(client, path, q, **kw):
    response = client.post(path, json={"content": q, "chatMode": True, **kw})
    assert "event: completed" in response.text
    return client.get(path).json()["items"][-1]


def test_study_tools_are_local_scoped_and_replayable(client):
    path = thread(client, "数学")
    other = thread(client, "生物")
    ask(client, other, "你是什么模型")
    ask(client, path, "你是什么模型")
    row = ask(client, path, "最近七天我提了多少个问题？", studyMemory="不要发给工具")
    assert row["contextInfo"] == {"turns": 0, "memoryUsed": False, "tool": "study_activity"}
    assert row["chatMode"] and row["usage"]["calls"] == 0 and not row["citations"]
    chart = json.loads(row["content"].split("~~~")[1].removeprefix("ui-json"))["blocks"][0]
    assert len(chart["rows"]) == 7 and sum(r[1] for r in chart["rows"]) == 1
    plan = ask(client, path, "/复习计划 7 30")
    assert plan["contextInfo"]["tool"] == "review_plan"
    assert "210 分钟" in plan["content"]
    bad = ask(client, path, "/复习计划 31 500")
    assert "1–30" in bad["content"] and bad["usage"]["calls"] == 0
    assert client.post(path, json={"content": "hi", "studyMemory": "a" * 321}).status_code == 422
    error = client.post(path, json={"content": "hi", "studyMemory": "private"})
    assert error.status_code == 422 and "private" not in error.text
    natural = ask(client, path, "制定3天复习计划，每天45分钟")
    assert "135 分钟" in natural["content"]


def test_plan_conserves_budget():
    from app.agent.review_plan import review_plan

    for days in (1, 7, 30):
        for minutes in (10, 41, 240):
            chart = review_plan(days, minutes)["blocks"][0]
            assert len(chart["rows"]) == days
            assert all(sum(row[1:]) == minutes for row in chart["rows"])
