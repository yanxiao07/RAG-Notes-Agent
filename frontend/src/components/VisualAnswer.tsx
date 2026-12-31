import { makeQuiz, record } from "../learning";
import { lazy, Suspense, useMemo, useState } from "react";
import { z } from "zod";
const Plot = lazy(() => import("./Plot"));
const label = z.string().trim().min(1).max(100);
const text = z.string().max(800);
const items = z
  .array(z.object({ title: label, text }))
  .min(1)
  .max(10);
const grid = {
  columns: z.array(label).min(2).max(8),
  rows: z
    .array(z.array(z.union([text, z.number().min(-1e15).max(1e15)])).max(8))
    .min(1)
    .max(80),
};
const block = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("chart"),
      kind: z.enum(["line", "bar", "pie", "scatter"]),
      ...grid,
    }),
    z.object({ type: z.literal("table"), ...grid }),
    z.object({ type: z.literal("compare"), items }),
    z.object({ type: z.literal("steps"), items }),
    z.object({
      type: z.literal("quiz"),
      question: text,
      options: z.array(text).min(2).max(8),
      answer: z.number().int().nonnegative(),
      explanation: text,
    }),
  ])
  .refine((b) => {
    if (b.type === "quiz") return b.answer < b.options.length;
    if (b.type !== "chart" && b.type !== "table") return true;
    if (b.rows.some((row) => row.length !== b.columns.length)) return false;
    if (b.type === "table") return true;
    if (
      b.kind === "pie" &&
      (b.columns.length !== 2 || b.rows.some((r) => Number(r[1]) < 0))
    )
      return false;
    return b.rows.every((row) =>
      row
        .slice(b.kind === "scatter" ? 0 : 1)
        .every((x) => typeof x === "number"),
    );
  });
const spec = z.object({ title: label, blocks: z.array(block).min(1).max(6) });
export type Block = z.infer<typeof block>;
export type Chart = Extract<Block, { type: "chart" }>;
const names = {
  line: "折线图",
  bar: "柱状图",
  pie: "饼图",
  scatter: "散点图",
  table: "查看数据",
};

export function AnswerBlock({
  onRecorded,
  b,
  library,
  topic,
  context,
}: {
  onRecorded?: (id: string) => void;
  b: Block;
  library?: string;
  topic: string;
  context: string;
}) {
  const [failed, fail] = useState(false);

  const [choice, select] = useState<number>();
  const [kind, setKind] = useState<Chart["kind"] | "table">(
    b.type === "chart" ? b.kind : "table",
  );
  if (b.type === "compare")
    return (
      <div className="visual-grid">
        {b.items.map((it, i) => (
          <section key={i}>
            <strong>{it.title}</strong>
            <div>{it.text}</div>
          </section>
        ))}
      </div>
    );
  if (b.type === "steps")
    return (
      <div>
        <div className="visual-tools">
          {b.items.map((it, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={(choice ?? 0) === i}
              onClick={() => select(i)}
            >
              {it.title}
            </button>
          ))}
        </div>
        <p aria-live="polite">{b.items[choice ?? 0].text}</p>
      </div>
    );
  if (b.type === "quiz")
    return (
      <div>
        <strong>{b.question}</strong>
        <div className="visual-grid">
          {b.options.map((option, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={choice === i}
              onClick={() => {
                select(i);
                if (library && choice === undefined) {
                  const quiz = makeQuiz(
                    topic,
                    b.question,
                    b.options,
                    b.answer,
                    b.explanation,
                    context,
                  );
                  void record(library, quiz, i === b.answer ? 3 : 1, i)
                    .then((added) => {
                      if (added) onRecorded?.(quiz.id);
                    })
                    .catch(() => fail(true));
                }
              }}
            >
              {option}
            </button>
          ))}
        </div>
        {library && (
          <small>
            {failed
              ? "本机存储不可用，未记录本题。"
              : "仅首次作答计入本机学习画像，错题自动加入复习。"}
          </small>
        )}
        {choice !== undefined && (
          <div role="status">
            {choice === b.answer ? "回答正确" : "再想一想"} · {b.explanation}
          </div>
        )}
      </div>
    );
  const table = (
    <div className="markdown-table-scroll">
      <table>
        <thead>
          <tr>
            {b.columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (b.type === "table") return table;
  const modes: (Chart["kind"] | "table")[] = ["line", "bar"];
  if (b.columns.length === 2 && b.rows.every((r) => Number(r[1]) >= 0))
    modes.push("pie");
  if (b.rows.every((r) => typeof r[0] === "number")) modes.push("scatter");
  modes.push("table");
  return (
    <div>
      <div className="visual-tools">
        {modes.map((m) => (
          <button
            type="button"
            aria-pressed={kind === m}
            onClick={() => setKind(m)}
            key={m}
          >
            {names[m]}
          </button>
        ))}
      </div>
      {kind === "table" ? (
        table
      ) : (
        <Suspense fallback={table}>
          <Plot chart={b} kind={kind} />
        </Suspense>
      )}
    </div>
  );
}
export default function VisualAnswer({
  source,
  library,
}: {
  source: string;
  library?: string;
}) {
  const data = useMemo(() => {
    try {
      if (source.length <= 16000) return spec.parse(JSON.parse(source));
    } catch {
      return undefined;
    }
  }, [source]);
  if (!data)
    return (
      <details open>
        <summary>互动内容格式不完整，查看原文</summary>
        <pre>{source}</pre>
      </details>
    );
  return (
    <section className="visual-answer">
      <h3>{data.title}</h3>
      {data.blocks.map((b, i) => (
        <AnswerBlock
          b={b}
          library={library}
          topic={data.title}
          context={data.blocks
            .flatMap((x) =>
              x.type === "chart" || x.type === "table"
                ? [x.columns, ...x.rows].map((row) => row.join(" · "))
                : [],
            )
            .join("\n")}
          key={i}
        />
      ))}
    </section>
  );
}
