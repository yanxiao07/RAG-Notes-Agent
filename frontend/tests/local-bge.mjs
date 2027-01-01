import { chromium } from "playwright";
import { createServer } from "vite";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const cwd = await mkdtemp(resolve(tmpdir(), "rag-bge-"));
const backend = resolve("../backend");
const python = resolve(
  backend,
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !k.toUpperCase().startsWith("APP_"),
  ),
);
const child = spawn(
  python,
  [
    "-c",
    `
import socket,uvicorn
from app.main import app
s=socket.socket()
s.bind(("127.0.0.1",0))
s.listen()
print(s.getsockname()[1],flush=True)
uvicorn.Server(uvicorn.Config(app, log_level="error")).run(sockets=[s])
`,
  ],
  {
    cwd,
    env: { ...env, PYTHONPATH: backend, APP_QUERY_REWRITE_ENABLED: "true" },
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
  },
);
let server, browser;
try {
  const lines = createInterface({ input: child.stdout });
  const port = await new Promise((ok, fail) => {
    const timer = setTimeout(
      () => fail(Error("backend startup timeout")),
      20000,
    );
    lines.on("line", (line) => {
      if (/^\d+$/.test(line)) {
        clearTimeout(timer);
        ok(line);
      }
    });
  });
  process.env.VITE_API_PROXY_TARGET = "http://127.0.0.1:" + port;
  server = await createServer({ server: { host: "127.0.0.1", port: 5199 } });
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + r.url());
  });
  const apiRoot = process.env.VITE_API_PROXY_TARGET + "/api/v1";
  const kb = await page.request.post(apiRoot + "/knowledge-bases", {
    data: { name: "复习测试课" },
  });
  assert.equal(kb.status(), 201);
  const { id } = await kb.json();
  const created = await page.request.post(
    apiRoot + "/knowledge-bases/" + id + "/notes",
    { data: { title: "实验安排", content: "实验报告提交日期为六月十日。" } },
  );
  assert.equal(created.status(), 201);
  await page.goto(server.resolvedUrls.local[0]);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("检索实验室").click();
  await page.getByLabel("检索知识库", { exact: true }).fill("实验报告提交日期");
  await button("检索证据").click();
  await page.getByText("原句检索 · 1 路").waitFor();
  await page
    .getByLabel("检索知识库", { exact: true })
    .fill("为什么模型会过拟合？");
  await button("检索证据").click();
  await page.getByText("Step-back · 已回退原句").waitFor();
  await page
    .getByLabel("检索知识库", { exact: true })
    .fill("一换数据就不准，怎么回事？");
  await button("检索证据").click();
  await page.getByText("HyDE · 已回退原句").waitFor();
  await page.getByLabel("检索知识库", { exact: true }).fill("实验报告提交日期");
  await button("检索证据").click();
  await page.getByText("原句检索 · 1 路").waitFor();
  await button("提议保存为学习笔记").click();
  await button("批准").click();
  await page.getByText("提议已批准，笔记已写入知识库。").waitFor();
  await page.reload();
  await button("资料与笔记").click();
  await button("复习 整理：实验安排").click();
  await page.setViewportSize({ width: 320, height: 720 });
  const answer = page.getByLabel("回忆内容");
  await answer.fill("六月十日");
  await button("查看答案与来源").click();
  await page
    .locator(".study-original")
    .getByText("实验报告提交日期为六月十日。")
    .waitFor();
  assert.equal(await answer.inputValue(), "六月十日");
  assert(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await button("已掌握").click();
  await button("完成").click();
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log("Study approval, reload and mobile recall OK");
  await page.reload();
  await page.clock.setFixedTime(new Date(Date.now() + 86400000));
  await button("学习中心").click();
  await button("掌握图谱").click({ timeout: 7000 });
  await button("到期回忆").click({ timeout: 4000 });
  await button("显示笔记").click();
  await page
    .getByRole("dialog")
    .getByText(/六月十日/)
    .first()
    .waitFor();
  await button("轻松").click();
  await button("结束复习").click();
  await button("基础诊断").waitFor();
  await page
    .locator(".skill-flow")
    .getByText(/仅自评/)
    .first()
    .waitFor();
  await button("复习队列").click();
  await page.getByText("当前到期 0 / 1").waitFor({ timeout: 5000 });
  await page.getByText(/笔记 · 2 次练习/).waitFor();
  await page.clock.setFixedTime(new Date());
  await button("问答助手").click();
  console.log("Due note, recall, FSRS rescheduling OK");
  const grading = await page.request.post(
    apiRoot + "/knowledge-bases/" + id + "/notes",
    {
      data: {
        title: "评分办法",
        content: "请认真复习。平时成绩占30%。注意提交时间。",
      },
    },
  );
  assert.equal(grading.status(), 201);
  await button("新建问答").click();
  await page.getByLabel("向问答助手提问").fill("平时成绩和期末成绩各占多少？");
  await button("发送问题").click();
  await button("平时成绩 引用 1").click({ timeout: 12000 });
  await page.locator("#review-panel mark").getByText("平时成绩占30%").waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await button("平时成绩 引用 1").waitFor();
  await page.getByLabel("证据覆盖").getByText("缺少依据").waitFor();
  console.log("Live coverage + highlights + reload OK");
  await button("新建问答").click();
  assert.equal(await page.locator("[name=sourceMode]").inputValue(), "auto");
  assert.equal(await page.getByLabel("思考强度").count(), 0);
  await button("学习助手").click();
  await page.getByLabel("计划天数").fill("5");
  await button("填入复习计划").click();
  await button("发送问题").click();
  await page
    .getByText("5 天复习计划 · 共 150 分钟")
    .waitFor({ timeout: 15000 });
  await page.locator(".visual-chart canvas").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "查看数据" }).click();
  assert.equal(await page.locator(".visual-answer tbody tr").count(), 5);
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 1280 });
  await page.getByText(/本地工具 · 复习计划/).waitFor();
  await page.locator(".visual-chart canvas").waitFor({ timeout: 15000 });
  if (process.env.PREVIEW)
    await page.screenshot({
      path: resolve(process.env.PREVIEW, "review-plan.png"),
    });
  await button("根据计划追问").click();
  assert.equal(await page.locator("[name=sourceMode]").inputValue(), "off");
  await button("学习助手").click();
  assert(await page.getByRole("radio", { name: "最近 1 轮" }).isChecked());
  await page.keyboard.press("Escape");
  assert.match(
    await page.getByLabel("向问答助手提问").inputValue(),
    /刚才的计划/,
  );
  console.log("Live study tools + replay OK");
  await button("整理成笔记").click({ timeout: 4000 });
  const book = page.getByRole("dialog", { name: "对话笔记" });
  await book.getByText("闭卷回忆", { exact: true }).waitFor();
  assert.equal(await book.locator("tbody tr").count(), 5);
  assert(!(await book.innerText()).includes("ui-json"));
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await book.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.querySelector(".notepaper").scrollWidth <=
            el.querySelector(".notepaper").clientWidth + 1,
      ),
    );
    if (process.env.PREVIEW)
      await page.screenshot({
        path: process.env.PREVIEW + "/notebook-" + width + ".png",
      });
  }
  await button("回忆卡").click();
  await book.getByText("展开原回答摘录").first().click();
  await button("编辑正文").click();
  await book.getByLabel("笔记标题").fill("本次复习");
  await button("提交提议").click();
  await button("批准入库").click();
  await book.getByText("已写入资料与笔记").waitFor();
  await page.keyboard.press("Escape");
  console.log("Notebook review + save OK");
  for (const [title, content] of [
    ["近邻分类", "KNN的原理是根据最近的邻居投票确定类别。KNN适合小规模数据。"],
    ["支持向量机", "SVM的原理是寻找最大间隔的分类超平面。"],
    ["树模型", "决策树通过特征划分样本。决策树适用于需要解释决策过程的任务。"],
  ]) {
    const created = await page.request.post(
      apiRoot + "/knowledge-bases/" + id + "/notes",
      { data: { title, content } },
    );
    assert.equal(created.status(), 201);
  }
  await button("新建问答").click();
  await page
    .getByLabel("向问答助手提问")
    .fill("对比 KNN、决策树和 SVM 的原理和适用场景");
  await button("发送问题").click();
  const matrix = page.getByLabel("证据覆盖").getByRole("table");
  await matrix.getByText("SVM", { exact: true }).waitFor({ timeout: 12000 });
  assert.equal(await matrix.getByText("有依据", { exact: true }).count(), 5);
  await matrix.getByText("缺少依据").waitFor();
  await page.setViewportSize({ width: 1440, height: 1080 });
  await matrix.getByRole("button", { name: /SVM · 原理 引用/ }).click();
  await page
    .locator("#review-panel mark")
    .getByText(/最大间隔/)
    .waitFor();
  if (process.env.PREVIEW)
    await page.screenshot({ path: process.env.PREVIEW + "/coverage.png" });
  await page.keyboard.press("Escape");
  await matrix.getByRole("button", { name: /KNN · 适用场景 引用/ }).click();
  assert.equal(await page.locator("#review-panel mark").count(), 1);
  assert.match(
    await page.locator("#review-panel mark").innerText(),
    /小规模数据/,
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 760 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  let tagRequests = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.endsWith("/tags")) tagRequests++;
  });
  const open = async () => {
    await page.goto(server.resolvedUrls.local[0]);
    await page
      .getByRole("button", { name: "运行设置", exact: true })
      .first()
      .click();
    await page.locator("[name=embeddingProvider]").waitFor();
  };
  await open();
  const select = page.locator("[name=embeddingProvider]");
  await select.selectOption("local_bge");
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.locator("[name=embeddingDimensions]").inputValue(),
      "512",
    );
    assert(
      await page
        .getByRole("button", { name: "测试 Embedding 连通性" })
        .isVisible(),
    );
  }
  await page.getByRole("button", { name: "测试 Embedding 连通性" }).click();
  await page.getByText(/本地 BGE 推理成功/).waitFor();
  assert.equal(tagRequests, 1, "one tag request per settings visit");
  await select.selectOption("hashing");
  assert.equal(await page.getByText(/本地 BGE 推理成功/).count(), 0);
  await select.selectOption("local_bge");
  await page.getByTitle("保存模型配置").click();
  await page.getByText("模型配置已安全保存。").waitFor();
  await open();
  assert.equal(await select.inputValue(), "local_bge");
  assert.equal(
    await page.locator("[name=embeddingModel]").inputValue(),
    "bge-small-zh-v1.5",
  );
  if (process.env.TEST_LOCAL_RERANKER === "1") {
    await page
      .locator("[name=rerankerProvider]")
      .selectOption("local_cross_encoder");
    await page.locator("[name=useReranker]").check();
    await button("测试 Reranker 连通性").click();
    await page
      .getByText(/本地 CrossEncoder 推理成功/)
      .waitFor({ timeout: 30000 });
    await page.getByTitle("保存模型配置").click();
    await page.getByText("模型配置已安全保存。").waitFor();
    await open();
    assert.equal(
      await page.locator("[name=rerankerProvider]").inputValue(),
      "local_cross_encoder",
    );
    assert(await page.locator("[name=useReranker]").isChecked());
    // 前一步已从 hashing 切到 BGE，先重建隔离测试库的向量。
    const rebuilt = await page.request.post(
      apiRoot + "/knowledge-bases/" + id + "/embeddings/rebuild",
    );
    assert(rebuilt.ok());
    const extra = await page.request.post(
      apiRoot + "/knowledge-bases/" + id + "/notes",
      { data: { title: "期末时间", content: "期末考试日期为七月一日。" } },
    );
    assert.equal(extra.status(), 201);
    await button("检索实验室").click();
    await page.getByLabel("检索知识库", { exact: true }).fill("期末考试日期");

    const search = page.waitForResponse(
      (r) => r.url().endsWith("/retrieval/search"),
      { timeout: 20000 },
    );
    await button("检索证据").click();
    const response = await search;
    const payload = await response.json();
    assert.equal(response.status(), 200);
    assert.equal(payload.reranker, "local_cross_encoder");
    assert.equal(payload.rerankerFallback, false);
    await page.getByText(/本地精排 · BGE/).waitFor({ timeout: 20000 });
    console.log("CrossEncoder real inference + persistence + search OK");
  }
  if (process.env.COMPILER_DOCX) {
    assert.equal(process.env.TEST_LOCAL_RERANKER, "1");
    const fresh = await page.request.post(apiRoot + "/knowledge-bases", {
      data: { name: "编译原理验收" },
    });
    assert.equal(fresh.status(), 201);
    await page.reload();
    await page.getByText("编译原理验收", { exact: true }).first().waitFor();
    await page.locator("button.import-source").click();
    await page.locator("#uploadFile").setInputFiles(process.env.COMPILER_DOCX);
    await page.locator("#uploadChunker").selectOption("structured");
    const uploaded = page.waitForResponse(
      (r) => r.url().endsWith("/documents/upload"),
      { timeout: 20000 },
    );
    await button("开始导入").click();
    const upload = await uploaded;
    assert.equal(upload.status(), 202);
    const jobId = (await upload.json()).ingestionJob.id;
    const started = Date.now();
    for (;;) {
      const job = await (
        await page.request.get(apiRoot + "/ingestion-jobs/" + jobId, {
          timeout: 120000,
        })
      ).json();
      if (job.state === "succeeded") break;
      assert.ok(
        ["queued", "pending", "running", "processing"].includes(job.state),
        job.state,
      );
      assert.ok(Date.now() - started < 150000);
      await new Promise((done) => setTimeout(done, 800));
    }
    console.log("DOCX indexed", Date.now() - started);
    await button("资料来源").click();
    await page
      .getByRole("menuitemradio", { name: "仅资料库", exact: true })
      .click();
    await page
      .getByLabel("向问答助手提问")
      .fill("根据资料说明 LEX 源程序通常分成哪三个部分？");
    await button("发送问题").click();
    const citation = page.locator(".sources button").first();
    await citation.click({ timeout: 90000 });
    const inspector = page.locator("#review-panel");
    assert.match(await inspector.innerText(), /辅助定义/);
    await page.keyboard.press("Escape");
    await page.reload();
    await citation.waitFor();
    console.log("Course citation + original + replay OK");
    await button("整理成笔记").click();
    await book.getByText("闭卷回忆", { exact: true }).waitFor();
    await button("编辑正文").click();
    await book.getByLabel("笔记标题").fill("词法分析复习");
    await button("提交提议").click();
    await button("批准入库").click();
    await book.getByText("已写入资料与笔记").waitFor({ timeout: 15000 });
    await page.keyboard.press("Escape");
    await page.reload();
    await button("资料与笔记").click();
    await button("复习 词法分析复习").click();
    await answer.fill("辅助定义、识别规则和用户子程序");
    await button("查看答案与来源").click();
    assert.match(await page.locator(".study-original").innerText(), /LEX/i);
    await button("已掌握").click();
    await button("完成").click();
    await page.reload();
    await page.clock.setFixedTime(new Date(Date.now() + 86400000));
    await button("学习中心").click();
    await button("掌握图谱").click();
    await button("到期回忆").click();
    await button("显示笔记").click();
    assert.match(await page.getByRole("dialog").innerText(), /LEX/i);
    await button("轻松").click();
    await button("结束复习").click();
    await button("复习队列").click();
    await page.getByText("当前到期 0 / 1").waitFor();
    console.log("Course notebook + recall + FSRS OK");
  }
  assert.deepEqual(errors, []);
  console.log("Local BGE real API + browser OK");
} finally {
  await browser?.close();
  await server?.close();
  if (child.exitCode === null)
    await new Promise((done) => {
      child.once("exit", done);
      child.kill();
    });
  await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
}
