import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({
  server: { host: "127.0.0.1", port: 5198 },
});
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const record = {
    id: "kb",
    name: "课程资料",
    updatedAt: "2026-01-01T12:00:00Z",
    indexStatus: "ready",
    graphStatus: "ready",
  };
  let reads = 0;
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      url = new URL(req.url()).pathname;
    if (url.endsWith("/workspace/identity"))
      return route.fulfill({ json: { workspaceId: "ws", actorId: null } });
    if (req.method() === "POST" && url.endsWith("/messages"))
      return route.fulfill({
        contentType: "text/event-stream",
        body: 'event: started\ndata: {"assistantMessageId":"msg"}\n\nevent: delta\ndata: {"text":"已接收片段"}\n\n',
      });
    if (url.endsWith("/messages")) reads++;
    const items = url.endsWith("/knowledge-bases")
      ? [record]
      : url.endsWith("/conversations")
        ? [{ ...record, id: "c", title: "实验讨论", knowledgeBaseId: "kb" }]
        : [];
    return route.fulfill({ json: { items } });
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page
    .getByText("实验讨论", { exact: true })
    .first()
    .waitFor({ timeout: 5000 });
  await page.getByLabel("向问答助手提问").fill("测试");
  await page.getByLabel("发送问题").click();
  await page
    .getByText(/响应流中断/)
    .first()
    .waitFor({ timeout: 3000 });
  await page.waitForLoadState("networkidle");
  assert.equal(reads, 1);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.getByText("已接收片段", { exact: true }).isVisible());
    assert(await page.getByText("生成失败", { exact: true }).isVisible());
    assert(await page.getByLabel("发送问题").isVisible());
  }
  await page.getByRole("button", { name: "重新编辑问题" }).click();
  assert.equal(await page.getByLabel("向问答助手提问").inputValue(), "测试");
  assert.deepEqual(errors, []);
  console.log("Interrupted answer retained at all four widths");
} finally {
  await browser.close();
  await server.close();
}
