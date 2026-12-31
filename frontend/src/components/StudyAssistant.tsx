import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal, X, CalendarDays, ChartColumn } from "lucide-react";
import "./study-assistant.css";

type Props = {
  turns: string;
  changeTurns: (value: string) => void;
  suggestion: string;
  explain: boolean;
  changeExplain: (value: boolean) => void;
  libraryId: string;
  enabled: boolean;
  busy: boolean;
  insert: (command: string) => void;
};
function read(key: string) {
  try {
    return localStorage.getItem(key)?.slice(0, 320) ?? "";
  } catch {
    return "";
  }
}

export function StudyAssistant({
  libraryId,
  enabled,
  busy,
  insert,
  turns,
  changeTurns,
  suggestion,
  explain,
  changeExplain,
}: Props) {
  const key = "rag-notes:preference:v1:" + libraryId;
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(() => read(key));
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [paused, pause] = useState(false);
  const [days, setDays] = useState("7");
  const [minutes, setMinutes] = useState("30");
  const candidate = suggestion && !saved.includes(suggestion) ? suggestion : "";
  const active = enabled && !paused && !!saved;
  useEffect(() => {
    function refresh(e: StorageEvent) {
      if (e.key === key || !e.key) setSaved(read(key));
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [key]);
  function save(value: string) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      setSaved(value);
      pause(false);
      dialog.current?.close();
    } catch {
      setError("无法修改本机存储，请检查浏览器设置。");
    }
  }
  function fill(value: string) {
    dialog.current?.close();
    insert(value);
  }
  return (
    <>
      <input type="hidden" name="studyMemory" value={active ? saved : ""} />
      <button
        type="button"
        aria-label="学习助手"
        className="study-control"
        title={active ? "学习助手 · 偏好已启用" : "学习助手"}
        aria-haspopup="dialog"
        disabled={busy}
        onClick={() => {
          setDraft(saved);
          setError("");
          dialog.current?.showModal();
        }}
      >
        <SlidersHorizontal size={16} />
        <span>
          {candidate ? "待确认偏好" : active ? "偏好已开" : "学习助手"}
        </span>
        {active && <i />}
      </button>
      {createPortal(
        <dialog
          className="study-dialog"
          ref={dialog}
          aria-labelledby="study-dialog-title"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <h2 id="study-dialog-title">学习助手</h2>
            <button
              type="button"
              aria-label="关闭学习助手"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </header>
          <div className="context-controls">
            <span>对话上下文</span>
            <label>
              <input
                type="checkbox"
                checked={explain}
                onChange={(e) => changeExplain(e.target.checked)}
              />
              显示检索过程
            </label>
          </div>
          <div className="turn-options" role="group" aria-label="对话上下文">
            {["0", "1", "3"].map((n) => (
              <label key={n}>
                <input
                  type="radio"
                  name="historyDepth"
                  checked={turns === n}
                  onChange={() => changeTurns(n)}
                />
                <span>{n === "0" ? "仅本次" : "最近 " + n + " 轮"}</span>
              </label>
            ))}
          </div>
          <p>
            选择带入模型的历史轮数。历史可能包含资料原文，选「仅本次」会同时暂停偏好。
          </p>
          <hr />
          <label htmlFor="study-pref">学习偏好</label>
          <p>
            保存在当前浏览器和资料库。直接回答时会发给模型，请勿填写隐私信息。
          </p>
          {candidate && (
            <div className="pref-proposal">
              建议记住「{candidate}」
              <button
                type="button"
                disabled={
                  draft.includes(candidate) ||
                  draft.length + candidate.length + 1 > 320
                }
                onClick={() =>
                  setDraft([draft, candidate].filter(Boolean).join("。"))
                }
              >
                加入草稿
              </button>
            </div>
          )}
          <textarea
            id="study-pref"
            maxLength={320}
            rows={3}
            placeholder="例如，我刚开始学算法，先用生活例子，再解释公式。"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="study-buttons">
            <small>{draft.length} / 320</small>
            {saved && (
              <button type="button" onClick={() => save("")}>
                删除偏好
              </button>
            )}
            <button
              type="button"
              className="save-pref"
              disabled={!draft.trim()}
              onClick={() => save(draft.trim())}
            >
              保存偏好
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {!enabled ? (
            <p>当前设置不使用学习偏好。</p>
          ) : (
            saved && (
              <label className="pref-check">
                <input
                  type="checkbox"
                  checked={!paused}
                  onChange={(e) => pause(!e.target.checked)}
                />
                使用已保存的偏好（重新进入后恢复）
              </label>
            )
          )}
          <hr />
          <h3>本地工具</h3>
          <p>选择工具会填入指令，点击发送后执行。工具本身不调用模型。</p>
          <button
            type="button"
            className="tool-row"
            onClick={() => fill("/学情")}
          >
            <ChartColumn size={18} />
            近七天提问量
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              fill("/复习计划 " + Number(days) + " " + Number(minutes));
            }}
          >
            <label>
              计划天数
              <input
                type="number"
                min={1}
                max={30}
                value={days}
                required
                onChange={(e) => setDays(e.target.value)}
              />
            </label>
            <label>
              每天分钟数
              <input
                type="number"
                min={10}
                max={240}
                value={minutes}
                required
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            <button type="submit">
              <CalendarDays size={16} />
              填入复习计划
            </button>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
