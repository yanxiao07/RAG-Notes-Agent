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
    env: { ...env, PYTHONPATH: backend },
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
