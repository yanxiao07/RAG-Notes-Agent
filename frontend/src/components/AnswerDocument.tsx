import { X, FileText } from "lucide-react";
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { get, set, del } from "idb-keyval";
import { Modal } from "./Modal";
import { MarkdownContent } from "./MarkdownContent";
import type { ConversationMessage } from "../api";
import "./workbench.css";

export function downloadMarkdown(text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  link.download = "RAG-Notes.md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function AnswerDocument({
  message,
  scope,
  close,
}: {
  message: ConversationMessage;
  scope: string;
  close: () => void;
}) {
  const key = JSON.stringify([
    "answer-draft",
    scope,
    message.workspaceId,
    message.id,
  ]);
  const [text, update] = useState(message.content);
  const [saved, setSaved] = useState(message.content);
  const [editing, edit] = useState(false);
  const [status, notify] = useState("读取草稿中…");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    get<string>(key)
      .then((v) => {
        if (active) {
          if (typeof v === "string") {
            update(v);
            setSaved(v);
          }
          notify(v !== undefined ? "已恢复本机草稿" : "原回答保持不变");
          setReady(true);
        }
      })
      .catch(() => {
        if (active) {
          notify("本机存储不可用，请导出");
          setReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [key]);
  async function save() {
    try {
      if (text === message.content) await del(key);
      else await set(key, text);
      setSaved(text);
      notify("已保存到本机");
    } catch {
      notify("保存失败，请导出 Markdown");
    }
  }
  const [wide, setWide] = useState(
    () => matchMedia("(min-width: 1120px)").matches,
  );
  useEffect(() => {
    const query = matchMedia("(min-width: 1120px)");
    const change = () => setWide(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  function requestClose() {
    if (text === saved || confirm("有未保存的修改，仍要关闭吗？")) close();
  }
  const body = (
    <>
      <div className="document-tools">
        <button aria-pressed={!editing} onClick={() => edit(false)}>
          阅读
        </button>
        <button
          disabled={!ready}
          aria-pressed={editing}
          onClick={() => edit(true)}
        >
          编辑
        </button>
        <button disabled={!ready} onClick={() => update(message.content)}>
          恢复原文
        </button>
        <button onClick={() => downloadMarkdown(text)}>导出 Markdown</button>
        <button disabled={!ready || text === saved} onClick={save}>
          保存草稿
        </button>
      </div>
      {editing ? (
        <textarea
          aria-label="编辑文稿"
          value={text}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <section className="stream document-reading">
          <MarkdownContent
            className="chat-message-content"
            library={scope}
            allowVisuals={message.chatMode}
            content={text}
          />
        </section>
      )}
      <small role="status">
        {text.length} 字符 · {status} {text !== saved ? " · 未保存" : ""}
      </small>
    </>
  );
  if (wide)
    return (
      <aside
        aria-label="文稿工作区"
        className="answer-document paper-side"
        onKeyDown={(e) => {
          if (e.key === "Escape") requestClose();
        }}
      >
        <header>
          <FileText size={18} />
          文稿工作区
          <button
            type="button"
            onClick={requestClose}
            aria-label="关闭文稿"
            title="关闭文稿"
          >
            <X size={18} />
          </button>
        </header>
        {body}
      </aside>
    );
  return createPortal(
    <Modal
      title="文稿工作区"
      className="answer-document"
      onClose={requestClose}
    >
      {body}
    </Modal>,
    document.body,
  );
}
