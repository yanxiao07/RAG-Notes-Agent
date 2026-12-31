import { createEmptyCard, fsrs, Rating, type Card, type Grade } from "ts-fsrs";
import { createStore, get, update, del } from "idb-keyval";
import type { Note } from "./api";

const engine = fsrs({ enable_fuzz: false });
export function makeQuiz(
  topic: string,
  question: string,
  options: string[],
  answer: number,
  explanation: string,
  context = "",
) {
  return {
    kind: "quiz" as const,
    id: JSON.stringify([question, options, answer, context]),
    context,
    topic,
    question,
    options,
    answer,
    explanation,
  };
}
export function makeNote(n: Pick<Note, "id" | "version" | "title">) {
  return {
    kind: "note" as const,
    id: "note:" + n.id,
    topic: "笔记回忆",
    question: n.title,
    noteId: n.id,
    version: n.version,
  };
}
type Material = ReturnType<typeof makeQuiz> | ReturnType<typeof makeNote>;
export type Entry = Material & {
  card: Card;
  wrong: number;
  firstRight: boolean;
  picked?: number;
  streak: number;
  reason?: string;
  history: { date: Date; grade: Grade }[];
};
export function visible(rows: Entry[], notes: Note[]) {
  const versions = new Map(notes.map((n) => [n.id, n.version]));
  return rows.filter(
    (r) => r.kind === "quiz" || versions.get(r.noteId) === r.version,
  );
}
export const ratings = [
  Rating.Again,
  Rating.Hard,
  Rating.Good,
  Rating.Easy,
] as const;
export function forecast(row: Entry, now: Date) {
  return engine.repeat(row.card, now);
}
// https://github.com/open-spaced-repetition/ts-fsrs — only the scheduler changes card dates.
export function apply(
  rows: Entry[],
  item: Material,
  grade: Grade,
  now: Date,
  picked?: number,
  expected?: number,
): Entry[] {
  const old = rows.find((r) => r.id === item.id);
  const prev =
    old?.kind === "note" && item.kind === "note" && old.version !== item.version
      ? undefined
      : old;
  if (expected !== undefined && prev?.card.reps !== expected)
    throw Error("记录已更新，请刷新学习中心");
  if (prev && expected === undefined && item.kind === "quiz") return rows;
  const missed = grade === Rating.Again;
  const scheduled = prev && now >= prev.card.due;
  const { card } = engine.next(prev?.card ?? createEmptyCard(now), now, grade);
  const row: Entry = {
    ...item,
    card,
    firstRight: prev?.firstRight ?? !missed,
    wrong: (prev?.wrong ?? 0) + Number(missed),
    picked: missed ? picked : prev?.picked,
    reason: prev?.reason,
    streak: missed ? 0 : (prev?.streak ?? 0) + Number(Boolean(scheduled)),
    history: [...(prev?.history ?? []), { date: now, grade }].slice(-100),
  };
  return [row, ...rows.filter((r) => r.id !== item.id)];
}
export function profile(rows: Entry[], now: Date) {
  const quizzes = rows.filter((r) => r.kind === "quiz");
  const mistakes = quizzes.filter((r) => r.wrong > 0);
  const pending = mistakes
    .filter((r) => r.streak < 2)
    .sort((a, b) => b.wrong - a.wrong || +a.card.due - +b.card.due);
  const sorted = [...rows].sort((a, b) => +a.card.due - +b.card.due);
  const due = sorted.filter((r) => r.card.due <= now);
  const firstRight = quizzes.filter((r) => r.firstRight).length;
  const topics = Array.from(new Set(quizzes.map((q) => q.topic)), (topic) => {
    const group = quizzes.filter((q) => q.topic === topic);
    return {
      topic,
      n: group.length,
      right: group.filter((q) => q.firstRight).length,
      weak: group.filter((q) => q.wrong && q.streak < 2).length,
    };
  }).sort((a, b) => b.weak - a.weak || a.right / a.n - b.right / b.n);
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + i);
    const next = new Date(day);
    next.setDate(day.getDate() + 1);
    return {
      day,
      count: rows.filter(
        (r) => (i === 0 || r.card.due >= day) && r.card.due < next,
      ).length,
    };
  });
  return { quizzes, mistakes, pending, sorted, due, firstRight, topics, week };
}

let store: ReturnType<typeof createStore> | undefined;
function db() {
  return (store ??= createStore("rag-personal-study-v1", "records"));
}
export async function readStudy(library: string) {
  return (await get<Entry[]>(library, db())) ?? [];
}
export function clearStudy(library: string) {
  return del(library, db());
}
export function changeStudy(library: string, fn: (rows: Entry[]) => Entry[]) {
  if (!library) throw Error("未选资料库");
  return update<Entry[]>(library, (rows) => fn(rows ?? []), db());
}
export function record(
  library: string,
  item: Material,
  grade: Grade,
  picked?: number,
  expected?: number,
) {
  return changeStudy(library, (rows) =>
    apply(rows, item, grade, new Date(), picked, expected),
  );
}
