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
