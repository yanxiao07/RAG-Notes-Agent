def test_branch_is_snapshot_and_search_is_scoped(client, session_factory):
    root = "/api/v1"
    kb = client.post(root + "/knowledge-bases", json={"name": "课程"}).json()["id"]
    url = root + "/conversations"
    parent = client.post(url, json={"knowledgeBaseId": kb, "title": "我的课"}).json()["id"]
    history = f"{url}/{parent}/messages"
    for text in ["首轮独特关键词", "后续内容"]:
        assert (
            client.post(history, json={"content": text, "sourceMode": "library"}).status_code == 200
        )
    original = client.get(history).json()["items"]
    from app.domain.agent.models import AgentRun

    with session_factory() as session:
        run = (
            session.query(AgentRun)
            .filter_by(conversation_id=parent)
            .order_by(AgentRun.created_at)
            .first()
        )
        run.output_json = {**run.output_json, "chatMode": True}
        session.commit()
    assert client.get(history).json()["items"][1]["chatMode"]
    fork = client.post(f"{url}/{parent}/branch", json={"before": original[2]["id"]})
    assert fork.status_code == 200
    branch = fork.json()
    assert branch["parentId"] == parent and branch["forkTurn"] == 2
    copied = client.get(url + "/" + branch["id"] + "/messages").json()["items"]
    assert [m["content"] for m in copied] == [m["content"] for m in original[:2]]
    assert copied[1]["chatMode"]
    assert copied[0]["id"] != original[0]["id"]
    assert len(client.get(history).json()["items"]) == 4
    assert (
        client.post(f"{url}/{parent}/branch", json={"before": copied[0]["id"]}).status_code >= 400
    )
    assert client.patch(f"{url}/{parent}", json={"pinned": True}).json()["pinned"]
    search = root + f"/knowledge-bases/{kb}/conversation-search"
    assert client.post(search, json={"query": "后续内容"}).json() == [parent]
    assert client.post(search, json={"query": "%"}).json() == []
    assert (
        client.post(f"{url}/{parent}/stop", json={"messageId": original[-1]["id"]}).status_code
        >= 400
    )
