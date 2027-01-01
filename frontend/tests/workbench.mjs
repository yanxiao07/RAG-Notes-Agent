import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({
  server: { host: "127.0.0.1", port: 5201 },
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
  page.setDefaultTimeout(4000);
  const chats = [
    "课程考核与评分",
    "实验报告要求",
    "机器学习复习提纲",
    ...Array.from({ length: 18 }, (_, i) => "学习记录 " + (i + 1)),
  ].map((title, i) => ({
    ...record,
    id: "c" + i,
    title,
    knowledgeBaseId: "kb",
  }));
  const citations = [2, 4].map((citationIndex, i) => ({
    citationIndex,
    quotes: [
      ["平时成绩占 40%，期末考试占 60%。", "期末考试成绩占总评的 50%。"][i],
    ],
    title: ["课程教学大纲", "期末考核通知"][i],
    content: ["平时成绩占 40%，期末考试占 60%。", "期末考试成绩占总评的 50%。"][
      i
    ],
    sourceId: "n" + i,
    sourceType: "note",
    locator: "第 1 段",
    score: 0.034,
  }));
  let release;
  const delay = new Promise((r) => {
    release = r;
  });
  let actorId = null;
  let modelOptions = { model: "reasoner-a", efforts: ["low", "high"] };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()).pathname;
    if (url.endsWith("/workspace/identity"))
      return route.fulfill({ json: { workspaceId: "ws", actorId } });
    if (url.endsWith("/assistant-options"))
      return route.fulfill({ json: modelOptions });
    if (url.includes("c1/messages")) await delay;
    if (url.endsWith("/notes/n0/sources"))
      return route.fulfill({
        json: [
          {
            available: true,
            title: "课程原文",
            locator: "文档 · 第 1 段",
            content: "原文核对样例",
          },
          { available: false },
        ],
      });
    const items = url.endsWith("/knowledge-bases")
      ? [record]
      : url.endsWith("/conversations")
        ? chats
        : url.endsWith("/notes")
          ? citations.map((c, i) => ({
              ...record,
              ...c,
              id: "n" + i,
              version: 1,
            }))
          : url.includes("c0/messages")
            ? [
                {
                  id: "q",
                  role: "user",
                  content: "期末考试占总成绩的比例是多少？",
                  citations: [],
                },
                {
                  id: "a",
                  role: "assistant",
                  state: "completed",
                  content:
                    "资料存在冲突，无法确定哪一项有效。请向任课老师核实。\n\n- 教学大纲中为 60%。[2]\n- 考核通知中为 50%。[4]",
                  coverage: {
                    retried: false,
                    newSources: 0,
                    stop: "",
                    cells: [
                      {
                        field: "期末成绩",
                        state: "conflict",
                        citations: [2, 4],
                      },
                    ],
                  },
                  citations,
                },
              ]
            : url.includes("c1/messages")
              ? [
                  {
                    id: "old",
                    role: "user",
                    content: "过期回答",
                    citations: [],
                  },
                ]
              : [];
    await route.fulfill({ json: { items } });
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.goto(server.resolvedUrls.local[0]);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    if (process.env.PREVIEW)
      await page.screenshot({
        path: process.env.PREVIEW + "/" + name + ".png",
        animations: "disabled",
      });
  };
  await page.getByText("1 项存在冲突").waitFor();
  await page.getByText("2 段原文").waitFor();
  await page.getByText("逐条核对原文").first().click();
  await page.locator(".inline-evidence button").last().click();
  await page
    .locator("#review-panel mark")
    .getByText(citations[1].content)
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("逐条核对原文").first().click();
  await btn("期末成绩 引用 4").click();
  await page
    .locator("#review-panel mark")
    .getByText(citations[1].content)
    .waitFor();
  await page.keyboard.press("Escape");
  await btn("查看引用 4").click();
  await page.getByLabel("证据检查器").getByText(citations[1].content).waitFor();
  await shot("sources");
  await page.keyboard.press("Escape");
  await page.getByLabel("证据检查器").waitFor({ state: "hidden" });
  await page.getByText(chats[1].title, { exact: true }).first().click();
  await page.getByText(chats[2].title, { exact: true }).first().click();
  release();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.getByText("过期回答").count(), 0);
  await shot("home");
  await page.getByText(chats[0].title, { exact: true }).first().click();
  await btn("查看引用 2").waitFor();
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (width === 390) await shot("mobile");
    await btn("查看引用 2").click();
    await page
      .getByLabel("证据检查器")
      .getByText(citations[0].content)
      .waitFor();
    await page.keyboard.press("Escape");
  }
  await btn("切换侧栏").click();
  await btn("切换知识库").click();
  assert(await btn("新建知识库").isVisible());
  await btn("新建知识库").click();
  await page.locator("#knowledgeBaseName").fill("知识库测试");
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await btn("资料与笔记").click();
  await page.getByLabel("筛选资料").fill("大纲");
  assert.equal(
    await page.getByText("期末考核通知", { exact: true }).count(),
    0,
  );
  await page.setViewportSize({ width: 1366, height: 880 });
  await page.getByLabel("筛选资料").clear();
  await shot("notes");
  await btn("开始复习").click();
  const study = page.getByRole("dialog");
  assert.equal(await study.getByText("原文核对样例").count(), 0);
  await btn("查看答案与来源").click();
  await study.getByText("原文核对样例").waitFor();
  await study.getByText("来源不可用").waitFor();
  await shot("review");
  await btn("再练一次").click();
  await btn("查看答案与来源").click();
  await btn("已掌握").click();
  await btn("查看答案与来源").click();
  await btn("已掌握").click();
  await study.getByText("本轮复习完成").waitFor();
  await page.keyboard.press("Escape");
  await btn("检索实验室").click();
  await shot("search");
  await btn("新建笔记").click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await btn("问答助手").click();
  const draft = page.getByLabel("向问答助手提问");
  await draft.fill("第一行");
  await draft.press("Shift+Enter");
  assert.equal(await draft.inputValue(), "第一行\n");
  await btn("新建问答").click();
  assert.equal(await draft.inputValue(), "");

  assert.equal(await page.locator("[name=sourceMode]").inputValue(), "auto");
  const choose = async (label, option) => {
    await btn(label).click();
    await page
      .getByRole("menuitemradio", { name: option, exact: true })
      .click();
  };
  await page.locator(".history").hover();
  await page.mouse.wheel(0, 150);
  await page.locator(".history-thumb").waitFor();
  await btn("资料来源").click();
  await page
    .getByRole("menuitemradio", { name: "自动检索", checked: true })
    .waitFor();
  await shot("source-menu");
  await page.keyboard.press("Escape");
  await page
    .getByRole("menu", { name: "资料来源" })
    .waitFor({ state: "detached" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "资料来源",
  );
  await btn("思考强度").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitemradio", { name: "深入思考" }).waitFor();
  await page
    .locator(".picker-model")
    .filter({ hasText: "reasoner-a" })
    .waitFor();
  await shot("effort-menu");
  await page.keyboard.press("Escape");
  await page
    .getByRole("menu", { name: "思考强度" })
    .waitFor({ state: "detached" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "思考强度",
  );
  const menu = page.getByRole("menu", { name: "资料来源" });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    // 等待上一次关闭后的焦点恢复，再从键盘打开，避免视口切换中指针落在移动的触发器上。
    await btn("资料来源").press("Enter");
    await menu.waitFor();
    await menu.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    const box = await menu.boundingBox();
    assert(
      box.x >= 0 &&
        box.x + box.width <= width &&
        box.y >= 0 &&
        box.y + box.height <= 820,
    );
    if (width === 390) await shot("menu-mobile");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "资料来源",
    );
  }
  await btn("思考强度").click();
  await page.keyboard.press("Escape");
  await choose("思考强度", "轻量思考");
  modelOptions = { model: "plain", efforts: [] };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await btn("思考强度").waitFor({ state: "detached" });
  modelOptions = { model: "reasoner-b", efforts: ["low", "high"] };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await btn("思考强度").waitFor();
  assert.equal(await page.locator("[name=effort]").inputValue(), "auto");
  await choose("思考强度", "轻量思考");
  await shot("unified");
  await btn("学习助手").click();
  await page.getByLabel("学习偏好").fill("先给例子，再解释公式");
  await btn("保存偏好").click();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await btn("学习助手").click();
    assert.equal(
      await page.getByLabel("学习偏好").inputValue(),
      "先给例子，再解释公式",
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (width === 1440) await shot("study-assistant");
    await page.keyboard.press("Escape");
  }
  await btn("学习助手").click();
  await page.getByText("仅本次", { exact: true }).click();
  assert.equal(
    await page.locator('input[name="studyMemory"]').inputValue(),
    "",
  );
  await page.getByText("最近 1 轮", { exact: true }).click();
  await btn("近七天提问量").click();
  assert.equal(await draft.inputValue(), "/学情");
  await draft.fill("画一个 DFA");
  const [live] = JSON.parse(
    readFileSync("../backend/evaluations/live-dialogue.json", "utf8"),
  );
  const example = live.content;
  const graph = JSON.parse(
    example.split("\x60\x60\x60graph-json")[1].split("\x60\x60\x60")[0],
  );
  assert.deepEqual(graph.edges, [
    ["I0", "S", "I1"],
    ["I0", "T", "I2"],
    ["I0", "a", "I3"],
    ["I1", ";", "I4"],
    ["I4", "T", "I5"],
    ["I4", "a", "I3"],
  ]);
  await draft.fill(live.query);
  const message = {
    role: "assistant",
    id: "model",
    updatedAt: record.updatedAt,
    createdAt: record.updatedAt,
    content:
      "## 第一节 状态图\n\n" +
      example +
      "\n\n## 第二节 练习\n\n" +
      "复习要点。".repeat(120),
    state: "completed",
    providerName: "openai_compatible",
    modelName: live.model,
    chatMode: true,
    citations: [],
    usage: live.usage,
  };
  await page.route("**/api/**", (route) => {
    const req = route.request();
    if (req.url().endsWith("/conversations") && req.method() === "POST")
      return route.fulfill({
        json: { ...chats[0], id: "new", title: "状态图演示" },
      });
    if (!req.url().endsWith("/messages")) return route.fallback();
    if (req.method() === "GET")
      return route.fulfill({ json: { items: [message] } });
    assert.equal(req.postDataJSON().sourceMode, "auto");
    assert.equal(req.postDataJSON().reasoningEffort, "low");
    assert.equal(req.postDataJSON().contextTurns, 1);
    assert.equal(req.postDataJSON().studyMemory, "先给例子，再解释公式");
    return route.fulfill({
      contentType: "text/event-stream",
      body:
        'event: started\ndata: {"assistantMessageId":"model"}\n\nevent: completed\ndata: ' +
        JSON.stringify(message) +
        "\n\n",
    });
  });
  await btn("发送问题").click();
  await page
    .getByRole("img", { name: "状态转移图" })
    .waitFor({ timeout: 15000 });
  await page
    .getByText(live.usage.totalTokens + " Token", { exact: false })
    .first()
    .waitFor();
  await page.setViewportSize({ width: 1440, height: 1350 });
  await page.locator(".token-info summary").click();
  await page
    .getByRole("img", { name: "状态转移图" })
    .evaluate((el) => el.decode());
  assert.equal(
    await page.locator(".markdown-table-scroll tbody tr").count(),
    6,
  );
  await page.getByLabel("跳转章节").first().selectOption("0");
  const download = page.waitForEvent("download");
  await btn("导出 Markdown").first().click();
  assert.equal((await download).suggestedFilename(), "RAG-Notes.md");
  await shot("study-chat");
  await btn("放大查看状态转移图").click();
  const reader = page.getByRole("dialog", { name: "图解阅读器" });
  await reader.waitFor();
  await btn("放大图解").click();
  await page.waitForFunction(
    () =>
      document.querySelector(".diagram-viewer output")?.textContent !== "100%",
  );
  await shot("diagram");
  await btn("适应窗口").click();
  await reader.getByText("100%", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await reader.waitFor({ state: "detached" });
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 850 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 1440, height: 1190 });
  const ui = JSON.parse(
    readFileSync("../backend/evaluations/live-ui.json", "utf8"),
  );
  Object.assign(message, {
    state: "streaming",
    content: '~~~ui-json\n{"title":"incomplete',
  });
  await page.reload();
  await page.getByText("正在生成互动内容…").waitFor({ timeout: 5000 });
  assert.equal(await page.getByText(/incomplete/).count(), 0);
  Object.assign(message, {
    state: "completed",
    content:
      ui.content +
      "\n\n```text\n1     # E + 25      #    归约 T → num\n2     # E + T    #    归约 E → E + T\n```\n\n## 第三部分 语义分析",
    usage: ui.usage,
  });
  await page.reload();
  await page.locator(".visual-chart canvas").waitFor({ timeout: 15000 });

  await btn("学习助手").click();
  assert.equal(
    await page.getByLabel("学习偏好").inputValue(),
    "先给例子，再解释公式",
  );
  await btn("删除偏好").click();
  await btn("学习助手").click();
  assert.equal(await page.getByLabel("学习偏好").inputValue(), "");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "查看数据" }).click();
  assert.equal(await page.locator(".visual-answer tbody tr").count(), 3);
  await page.getByRole("button", { name: "柱状图" }).click();
  await page.locator(".visual-chart canvas").waitFor();
  await page.getByRole("button", { name: "增加 3 页" }).click();
  await page.getByText(/再想一想/).waitFor();
  await page.getByRole("button", { name: "减少 3 页" }).click();
  await page.getByText(/回答正确/).waitFor();
  assert.equal(
    await page.getByRole("heading", { name: "第三部分 语义分析" }).count(),
    1,
  );
  await shot("dynamic-ui");
  await page.setViewportSize({ width: 1440, height: 900 });
  await btn("打开文稿").last().click();
  const paper = page.getByRole("complementary", { name: "文稿工作区" });
  await paper.waitFor({ timeout: 3500 });
  const left = await page.locator("#assistant-composer").boundingBox();
  assert.ok(left.x + left.width <= (await paper.boundingBox()).x);
  await shot("split-document");
  await btn("编辑").last().click();
  await page.getByLabel("编辑文稿").fill("右侧草稿");
  await btn("保存草稿").click();
  await page.getByText(/已保存到本机/).waitFor({ timeout: 3000 });
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 820 });
    await page
      .getByRole("dialog", { name: "文稿工作区" })
      .waitFor({ timeout: 3000 });
    assert.equal(await page.getByLabel("编辑文稿").inputValue(), "右侧草稿");
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1190 });
  async function checkPng() {
    const download = page.waitForEvent("download", { timeout: 8000 });
    await btn("导出 PNG").click();
    const file = await download;
    assert.equal(
      readFileSync(await file.path()).toString("hex", 0, 8),
      "89504e470d0a1a0a",
    );
  }
  await btn("放大查看图表").click();
  await btn("放大图解").click();
  await btn("关闭图解").click();
  await checkPng();
  await page.reload();
  await btn("学习中心").click({ timeout: 3000 });
  await page.getByText("首次答对 0 / 1").waitFor({ timeout: 5000 });
  await shot("learning");
  for (const [user, count] of [
    ["student-b", 0],
    [null, 1],
  ]) {
    actorId = user;
    await page.reload();
    await btn("学习中心").click();
    await page.getByText("首次答对 0 / " + count).waitFor({ timeout: 5000 });
  }
  await page.route("**/mind-maps", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "m1",
            title: "数据分析入门",
            graph: {
              nodes: ["课程", "阅读统计", "平均数", "三周阅读量趋势与自测"].map(
                (label, i) => ({
                  id: String(i),
                  label,
                  kind: i === 0 ? "root" : "topic",
                  position: { x: i ? 240 : 0, y: i ? 90 * (i - 1) : 90 },
                }),
              ),
              edges: [1, 2, 3].map((i) => ({
                id: "e" + i,
                source: "0",
                target: String(i),
              })),
            },
          },
        ],
      },
    }),
  );
  let taught;
  await page.route("**/tutor", (route) => {
    taught = route.request().postDataJSON();
    return route.fulfill({
      json: {
        lesson: "平均数是总和除以数量。",
        quiz: {
          type: "quiz",
          question: "2 和 4 的平均数是？",
          options: ["三", "六"],
          answer: 0,
          explanation: "六除以二。",
        },
        source: null,
        usage: { reported: 1, totalTokens: 50 },
      },
    });
  });
  await btn("掌握图谱").click({ timeout: 3000 });
  await choose("学习目标", "三周阅读量趋势与自测");
  await choose("直接先修", "平均数");
  await btn("基础诊断").waitFor();
  await shot("mastery");
  await checkPng();
  await btn("基础诊断").click();
  await btn("六").click();
  await btn("针对纠错").waitFor();
  assert.equal(taught.topic, "平均数");
  assert.equal(taught.useLibrary, false);
  const node = page
    .locator(".skill-flow .react-flow__node")
    .filter({ hasText: "平均数" });
  await node.getByText(/待巩固/).waitFor();
  assert(
    await node.evaluate((el) => {
      const n = el.getBoundingClientRect(),
        p = el.closest(".skill-flow").getBoundingClientRect();
      return (
        n.x >= p.x && n.right <= p.right && n.y >= p.y && n.bottom <= p.bottom
      );
    }),
  );
  await page.locator(".skill-flow .react-flow__edge-path").first().waitFor();
  await shot("tutor");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page
        .locator(".mastery")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    if (width === 390) {
      await page.waitForFunction(() => {
        const p = document.querySelector(".skill-flow").getBoundingClientRect();
        return [
          ...document.querySelectorAll(".skill-flow .react-flow__node"),
        ].every((el) => {
          const n = el.getBoundingClientRect();
          return n.left >= p.x && n.right <= p.right && n.width > 0;
        });
      });
      await shot("mastery-mobile");
    }
  }

  await btn("撤销本题记录").click();
  await btn("基础诊断").waitFor();
  await choose("直接先修", "未指定");
  await btn("针对纠错").waitFor();
  await btn("学习画像").click();

  await btn("错题本").click();
  await btn("查看解析").click();
  await page.getByText("上次错选 · 增加 3 页").waitFor();
  await page.getByText(/两个选项的变化方向相反/).waitFor();
  await btn("审题遗漏").click();
  await page.getByRole("button", { name: "审题遗漏", pressed: true }).waitFor();
  await shot("errors");
  await btn("立即重练").click();
  await page
    .getByRole("dialog")
    .getByText(/第二周.*18/)
    .first()
    .waitFor();
  await btn("减少 3 页").click();
  await btn("记得").click();
  await page.getByText("本轮已完成").waitFor();
  await btn("结束复习").click();
  await btn("学习画像").click();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert(
      await page
        .locator(".learning-center")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    if (width === 390) await shot("learning-mobile");
  }
  await btn("错题本").click();
  await btn("出变式题").click();
  assert.match(
    await page.getByLabel("向问答助手提问").inputValue(),
    /审题遗漏/,
  );
  await page.reload();
  await page.locator(".visual-chart canvas").waitFor({ timeout: 15000 });

  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 850 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 1440, height: 1190 });
  message.content =
    "~~~ui-json\n" +
    JSON.stringify({
      title: "演示",
      blocks: [
        {
          type: "steps",
          items: [
            { title: "准备", text: "准备材料" },
            { title: "观察", text: "比较实验结果" },
          ],
        },
        { type: "compare", items: [{ title: "方案一", text: "对照组" }] },
      ],
    }) +
    "\n~~~";
  await page.reload();
  await page.getByRole("button", { name: "观察" }).click();
  await page.getByText("比较实验结果").waitFor();
  await page.getByText("对照组").waitFor();
  message.content =
    '~~~ui-json\n{"title":"invalid","blocks":[{"type":"script"}]}\n~~~';
  await page.reload();
  await page
    .getByText(/invalid/)
    .first()
    .waitFor();
  assert.equal(await page.locator(".visual-answer").count(), 0);
  const [scores, plan] = JSON.parse(
    readFileSync("../backend/evaluations/live-unified.json", "utf8"),
  );
  Object.assign(message, scores);
  await page.reload();
  await page.locator(".visual-chart canvas").waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 1440, height: 1500 });
  await page.getByRole("button", { name: "79.5 分", exact: true }).click();
  await page
    .getByText(/回答正确/)
    .first()
    .waitFor();
  await shot("scores");
  Object.assign(message, plan);
  await page.reload();
  await page.locator(".visual-chart canvas").nth(1).waitFor({ timeout: 15000 });
  await page
    .getByText(/提问统计 → 复习计划/)
    .first()
    .waitFor();
  await shot("agent-plan");
  const preference = "我更喜欢用日常例子解释";
  Object.assign(message, { role: "user", content: preference });
  await page.reload();
  await page.getByText("待确认偏好").first().waitFor();
  await btn("学习助手").click();
  await btn("加入草稿").click();
  assert.equal(await page.getByLabel("学习偏好").inputValue(), preference);
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator('input[name="studyMemory"]').inputValue(),
    "",
  );
  await btn("学习助手").click();
  await btn("加入草稿").click();
  await btn("保存偏好").click();
  assert.equal(
    await page.locator('input[name="studyMemory"]').inputValue(),
    preference,
  );
  await choose("资料来源", "仅资料库");
  assert.equal(
    await page.locator('input[name="studyMemory"]').inputValue(),
    "",
  );

  await btn("检索实验室").click();
  await page.getByText("检索消融实验").click();
  await page.getByText("本地交叉编码器").first().waitFor();
  await shot("ablation");
  await page.route("**/runtime/extensions", (route) =>
    route.fulfill({
      json: { chunkers: [{ name: "structured", version: "1.4.0" }] },
    }),
  );
  await page.route("**/documents/upload", (route) =>
    route.fulfill({
      status: 202,
      json: { document: { id: "file1" }, ingestionJob: { id: "job1" } },
    }),
  );
  await page.route("**/ingestion-jobs/job1", (route) =>
    route.fulfill({
      json: { state: "dead_letter", errorMessage: "入库已终止" },
    }),
  );
  await page.reload();
  await page.locator("button.import-source").click();
  await page.locator("#uploadFile").setInputFiles({
    name: "test.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("test"),
  });
  await btn("开始导入").click();
  await page.getByText("入库已终止").waitFor({ timeout: 3000 });
  assert.deepEqual(errors, []);
  console.log("Workbench passed");
} finally {
  await browser.close();
  await server.close();
}
