import { useState } from "react";
import type { Note } from "../api";
import { forecast, ratings, record, type Entry } from "../learning";
import { Modal } from "./Modal";
import { MarkdownContent } from "./MarkdownContent";
import { CheckCircle2 } from "lucide-react";

function interval(date: Date, now: Date) {
  const mins = Math.max(1, Math.round((+date - +now) / 60000));
  return mins < 60
    ? mins + " 分钟"
    : mins < 1440
      ? Math.round(mins / 60) + " 小时"
      : Math.round(mins / 1440) + " 天";
}
export function RecallRound({
  library,
  cards,
  notes,
  close,
  refresh,
}: {
  library: string;
  cards: Entry[];
  notes: Note[];
  close: () => void;
  refresh: () => void;
}) {
  const [index, next] = useState(0);
  const [choice, choose] = useState<number>();
  const [saving, save] = useState(false);
  const [error, warn] = useState("");
  const [misses, miss] = useState(0);
  const row = cards[index];
  const now = new Date();
  const times = row && forecast(row, now);
  const wrong = row?.kind === "quiz" && choice !== row.answer;
  async function grade(g: (typeof ratings)[number]) {
    save(true);
    try {
      await record(
        library,
        row,
        g,
        row.kind === "quiz" ? choice : undefined,
        row.card.reps,
      );
      if (g === 1) miss(misses + 1);
      next(index + 1);
      choose(undefined);
      refresh();
    } catch {
      warn("未能保存本题。请关闭后刷新学习中心，检查本机存储。");
    } finally {
      save(false);
    }
  }
  return (
    <Modal
      title="间隔复习"
      className="recall-round"
      onClose={() => {
        if (!saving) close();
      }}
    >
      {row ? (
        <section key={row.id}>
          <small>
            {index + 1} / {cards.length}　·　{row.topic}
          </small>
          <progress
            value={index}
            max={cards.length}
            aria-label="本轮复习进度"
          />
          <h2>{row.question}</h2>
          {row.kind === "quiz" ? (
            <>
              {row.context && <pre>{row.context}</pre>}
              {row.options.map((s, i) => (
                <button
                  key={i}
                  disabled={choice !== undefined}
                  className={
                    choice === undefined
                      ? ""
                      : i === row.answer
                        ? "right"
                        : i === choice
                          ? "wrong"
                          : ""
                  }
                  onClick={() => choose(i)}
                >
                  {s}
                </button>
              ))}
              {choice !== undefined && (
                <p role="status">
                  {wrong ? "本次答错" : "本次答对"} · {row.explanation}
                </p>
              )}
            </>
          ) : choice === undefined ? (
            <>
              <p>不看笔记，先复述核心要点。</p>
              <button onClick={() => choose(0)}>显示笔记</button>
            </>
          ) : (
            <MarkdownContent
              content={
                notes.find((n) => n.id === row.noteId)?.content || "暂无正文"
              }
            />
          )}
          {choice !== undefined && (
            <>
              <small>
                选择记忆程度，保存本次结果并进入下一张。下方为预计间隔。
              </small>
              <div className="rating-row">
                {ratings.map((g) => (
                  <button
                    key={g}
                    disabled={
                      saving ||
                      !!error ||
                      (wrong && g !== 1) ||
                      (row.kind === "quiz" && !wrong && g === 1)
                    }
                    onClick={() => void grade(g)}
                    aria-label={["", "忘记", "困难", "记得", "轻松"][g]}
                  >
                    {["", "忘记", "困难", "记得", "轻松"][g]}
                    <small>{interval(times[g].card.due, now)}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      ) : (
        <section role="status">
          <CheckCircle2 size={32} />
          <h2>本轮已完成</h2>
          <p>
            已复习 {cards.length} 张，其中 {misses}{" "}
            张需要重学。下一次复习时间已更新。
          </p>
          <button onClick={close}>结束复习</button>
        </section>
      )}
    </Modal>
  );
}
