import { useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpenText,
  FilePenLine,
  GalleryVerticalEnd,
  ArrowUpRight,
  NotebookPen,
  Download,
  ScanText,
  Workflow,
} from "lucide-react";
import { api } from "../api";
import { Modal } from "./Modal";
import { MarkdownContent } from "./MarkdownContent";
import "./notebook.css";

type Draft = Awaited<ReturnType<typeof api.studyNote>>;

export function Notebook({
  cid,
  library,
  onSaved,
}: {
  cid: string;
  library: string;
  onSaved: () => void;
}) {
  const [open, show] = useState(false);
  const [draft, set] = useState<Draft>();
  const [mode, view] = useState("预览");
  const [busy, wait] = useState("");
  const [error, warn] = useState("");
  const [proposal, review] = useState("");
  const [saved, finish] = useState(false);
  const [last, scope] = useState(false);
  const [model, enable] = useState(false);
  const [sources, lookup] = useState(false);
  const [dirty, edit] = useState(false);
  async function run(label: string, task: () => Promise<void>) {
    wait(label);
    warn("");
    try {
      await task();
    } catch (e) {
      warn(e instanceof Error ? e.message : "操作未完成，请重试。");
    } finally {
      wait("");
    }
  }
  function generate() {
    if (dirty && !window.confirm("重新整理会覆盖编辑内容，继续吗？")) return;
    void run("正在整理问答…", async () => {
      set(await api.studyNote(cid, last, model, sources));
      view("预览");
      edit(false);
    });
  }
  function save() {
    if (!draft) return;
    void run(proposal ? "正在写入…" : "正在提交…", async () => {
      if (!proposal) {
        const data = await api.createProposal(
          library,
          draft.title.trim(),
          draft.content.trim(),
          "从对话 " +
            cid +
            " 的 " +
            draft.cards.length +
            " 轮问答整理，经用户提交。",
          draft.evidenceSnapshot,
        );
        review(data.proposal.id);
        view("预览");
      } else {
        const result = await api.approveProposal(proposal);
        if (result.state !== "approved")
          throw new Error("提议尚未批准，请查看审批状态。");
        finish(true);
        onSaved();
      }
    });
  }
  function download() {
    if (!draft) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["# " + draft.title + "\n\n" + draft.content], {
        type: "text/markdown;charset=utf-8",
      }),
    );
    a.download = "学习笔记.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <button
        type="button"
        className="make-note"
        onClick={() => {
          show(true);
          if (!draft && !busy) generate();
        }}
      >
        <NotebookPen size={16} />
        整理成笔记
      </button>
      {open &&
        createPortal(
          <Modal
            className="notebook"
            title="对话笔记"
            onClose={() => show(false)}
          >
            <div className="notegrid">
              <div className="notepaper">
                <nav aria-label="笔记视图">
                  {(
                    [
                      ["预览", BookOpenText],
                      ["编辑正文", FilePenLine],
                      ["回忆卡", GalleryVerticalEnd],
                    ] as const
                  ).map(([label, Icon]) => (
                    <button
                      key={label}
                      aria-pressed={mode === label}
                      disabled={
                        !draft || !!busy || (label === "编辑正文" && !!proposal)
                      }
                      onClick={() => view(label)}
                    >
                      <Icon size={15} />
                      {label}
                    </button>
                  ))}
                </nav>
                <div className="noteleaf" key={mode}>
                  {!draft ? (
                    <p role="status">{busy || "暂无草稿，请重新整理。"}</p>
                  ) : mode === "编辑正文" ? (
                    <>
                      <input
                        disabled={!!busy}
                        aria-label="笔记标题"
                        maxLength={240}
                        value={draft.title}
                        onChange={(e) => {
                          edit(true);
                          set({ ...draft, title: e.target.value });
                        }}
                      />
                      <textarea
                        disabled={!!busy}
                        aria-label="Markdown 正文"
                        maxLength={500000}
                        value={draft.content}
                        onChange={(e) => {
                          edit(true);
                          set({ ...draft, content: e.target.value });
                        }}
                      />
                    </>
                  ) : mode === "回忆卡" ? (
                    <>
                      <h2>先回想，再核对</h2>
                      <p>根据原始对话生成，编辑笔记不会更改摘录。</p>
                      {draft.cards.map((card, i) => (
                        <section className="recall-slip" key={card.messageId}>
                          <small>问题 {i + 1}</small>
                          <h3>{card.question}</h3>
                          <details>
                            <summary>展开原回答摘录</summary>
                            <p>{card.answer}</p>
                            <small>{card.source || "待核对"}</small>
                          </details>
                          <button
                            onClick={() => {
                              show(false);
                              requestAnimationFrame(() =>
                                document
                                  .getElementById("turn-" + card.messageId)
                                  ?.scrollIntoView({ block: "center" }),
                              );
                            }}
                          >
                            回到原回答
                            <ArrowUpRight size={14} />
                          </button>
                        </section>
                      ))}
                    </>
                  ) : (
                    <>
                      <small className="note-kicker">
                        <ScanText size={15} /> 学习札记　/　{draft.cards.length}{" "}
                        轮问答
                      </small>
                      <h2>{draft.title}</h2>
                      <MarkdownContent content={draft.content} />
                    </>
                  )}
                </div>
              </div>
              <div className="note-tools">
                {!proposal && (
                  <fieldset disabled={!!busy}>
                    <legend>整理范围</legend>
                    <div>
                      {["最近 12 轮", "最后一轮"].map((t, i) => (
                        <button
                          key={t}
                          aria-pressed={Boolean(i) === last}
                          onClick={() => scope(Boolean(i))}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <label>
                      <input
                        type="checkbox"
                        checked={model}
                        onChange={(e) => enable(e.target.checked)}
                      />
                      模型提炼
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={sources}
                        onChange={(e) => lookup(e.target.checked)}
                      />
                      在本库补查原句
                    </label>
                    <p>
                      {model
                        ? "发送所选问答至当前模型，最多两轮提炼。"
                        : "默认仅摘录对话，不调用聊天模型。"}
                      {sources && "最多检索 4 次，可能使用已配置的外部服务。"}
                    </p>
                    <button className="regenerate" onClick={generate}>
                      重新整理
                    </button>
                  </fieldset>
                )}
                {draft && (
                  <>
                    <h3>
                      <Workflow size={16} />
                      执行记录
                    </h3>
                    <ol>
                      {draft.trace.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                    {!!draft.usage.calls && (
                      <small>
                        已报告 {draft.usage.totalTokens} Token ·{" "}
                        {draft.usage.reported}/{draft.usage.calls} 次
                      </small>
                    )}
                    <p>原句匹配只检查摘录，摘要仍需核对。</p>
                  </>
                )}
              </div>
            </div>
            <footer>
              <button disabled={!draft} onClick={download}>
                <Download size={15} />
                导出 MD
              </button>
              <span role="status">
                {error ||
                  busy ||
                  (saved
                    ? "已写入资料与笔记"
                    : proposal
                      ? "提议待批准，尚未写入"
                      : "草稿仅在当前对话页面保留")}
              </span>
              {!saved && (
                <button
                  className="publish"
                  disabled={
                    !!busy || !draft?.title.trim() || !draft.content.trim()
                  }
                  onClick={save}
                >
                  {proposal ? "批准入库" : "提交提议"}
                </button>
              )}
            </footer>
          </Modal>,
          document.body,
        )}
    </>
  );
}
