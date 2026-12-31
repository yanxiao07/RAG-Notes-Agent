import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/api.ts";

for (const kind of ["streamConversationMessage", "streamAgentResearch"]) {
  test(kind, async (t) => {
    let data;
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (const byte of new TextEncoder().encode(data))
                controller.enqueue(Uint8Array.of(byte));
              controller.close();
            },
          }),
        ),
    );
    const completed = [];
    const handlers = {
      onEvent() {},
      onDelta() {},
      onCompleted(value) {
        completed.push(value);
      },
    };
    const run = () =>
      api[kind](
        "id",
        "问题",
        kind === "streamAgentResearch" ? "auto" : false,
        handlers,
      );
    data = 'event: delta\ndata: {"text":"片段"}\n\n';
    await assert.rejects(run(), /中断/);
    assert.equal(completed.length, 0);
    data = 'event: error\ndata: {"message":"服务失败"}\n\n';
    await assert.rejects(run(), /服务失败/);
    data = 'event: completed\r\ndata: {"id":\r\ndata: "完成"}\r\n\r\n';
    await run();
    assert.deepEqual(completed, [{ id: "完成" }]);
    data = 'event: completed\ndata: {"id":"ok"}\n\n';
    await run();
    assert.equal(completed[1].id, "ok");
  });
}

test("library resources continue by total or hasMore and ignore repeated ids", async (t) => {
  t.mock.method(globalThis, "fetch", async (path) => {
    const url = new URL(path, "http://localhost");
    const next = url.searchParams.get("offset") === "2";
    return Response.json({
      items: next ? [{ id: "b" }, { id: "c" }] : [{ id: "a" }, { id: "b" }],
      ...(url.pathname.endsWith("/conversations")
        ? { hasMore: !next }
        : { meta: { total: 4 } }),
    });
  });
  for (const list of [
    api.listKnowledgeBases,
    api.listNotes,
    api.listDocuments,
    api.listConversations,
  ]) {
    assert.deepEqual(
      (await list("library")).items.map((r) => r.id),
      ["a", "b", "c"],
    );
  }
});
