import { createEmptyCard, fsrs, Rating, type Card, type Grade } from "ts-fsrs";
import { createStore, get, update, delMany } from "idb-keyval";
import type { Note, WorkspaceIdentity } from "./api";

// 匿名本机模式沿用历史键。登录用户不读取未归属的旧记录。
export function studyKey(
  { workspaceId, actorId }: WorkspaceIdentity,
  library: string,
) {
  return actorId === null
    ? library
    : JSON.stringify([workspaceId, actorId, library]);
}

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
export function groupTopics(rows: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const item of rows) {
    const topic = (item.kind === "note" ? item.question : item.topic).trim();
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic)!.push(item);
  }
  return groups;
}
export function progress(rows: Entry[], now: Date) {
  const quizzes = rows.filter((r) => r.kind === "quiz");
  const mistakes = quizzes.filter((r) => r.wrong > 0);
  const pending = mistakes
    .filter((r) => r.streak < 2)
    .sort((a, b) => b.wrong - a.wrong || +a.card.due - +b.card.due);
  const sorted = [...rows].sort((a, b) => +a.card.due - +b.card.due);
  const due = sorted.filter((r) => r.card.due <= now);
  const firstRight = quizzes.filter((r) => r.firstRight).length;
  return { quizzes, mistakes, pending, sorted, due, firstRight };
}
export function profile(rows: Entry[], now: Date) {
  const stats = progress(rows, now);
  const topics = Array.from(groupTopics(stats.quizzes), ([topic, group]) => {
    const { firstRight, pending } = progress(group, now);
    return { topic, n: group.length, right: firstRight, weak: pending.length };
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
  return { ...stats, topics, week };
}

let store: ReturnType<typeof createStore> | undefined;
function db() {
  return (store ??= createStore("rag-personal-study-v1", "records"));
}
export async function readStudy(library: string) {
  return (await get<Entry[]>(library, db())) ?? [];
}
export function clearStudy(library: string) {
  return delMany([library, ["prereqs", library]], db());
}
export type Link = [string, string];
export async function readLinks(library: string) {
  return (await get<Link[]>(["prereqs", library], db())) ?? [];
}
export function changeLinks(library: string, fn: (links: Link[]) => Link[]) {
  return update<Link[]>(["prereqs", library], (rows) => fn(rows ?? []), db());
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
  let changed = false;
  return changeStudy(library, (rows) => {
    const next = apply(rows, item, grade, new Date(), picked, expected);
    changed = next !== rows;
    return next;
  }).then(() => changed);
}

// 可复核的选项差异只用于提示。错因标签由学习者确认。
export function hint(q: Extract<Entry, { kind: "quiz" }>) {
  const picked = q.options[q.picked!] ?? "";
  const key = q.options[q.answer];
  if (/不正确|不属于|不符合|错误的是|除外|不可能/.test(q.question))
    return "先圈出题干的否定条件，再逐项判断是否符合。";
  const up = /上升|增加|增长|提升|上调/;
  const down = /下降|减少|降低|下调|下跌/;
  if (
    (up.test(picked) && down.test(key)) ||
    (up.test(key) && down.test(picked))
  )
    return "两个选项的变化方向相反。先标出起点和终点，再用终值减去初值。";
  const units =
    /^([-+]?\d+(?:\.\d+)?)\s*(毫米|厘米|千米|米|秒|分钟|小时|克|千克|%|页|分|元|天|次)?$/;
  const a = picked.trim().match(units),
    b = key.trim().match(units);
  if (a && b) {
    if (a[2] !== b[2]) return "两个选项的单位不同，先统一单位再比较数值。";
    return "选项数值不同。检查计算顺序、分母和四舍五入规则。";
  }
  return "写出两个选项的关键区别，再举一个只符合其中一项的例子。";
}
export function variantPrompt(q: Extract<Entry, { kind: "quiz" }>) {
  return [
    "请根据以下错题训练我。题面仅供参考，请先独立核对答案。",
    "针对" +
      (q.reason || "我上次的错误") +
      "解释我可能混淆的地方，再出两道考查相同知识点、情境和数字不同的交互式单选题。不要在题前透露答案。",
    "复盘提示：" + hint(q),
    "主题：" + q.topic,
    q.context,
    q.question,
    "选项：" + q.options.join(" / "),
    "上次错选：" + q.options[q.picked!],
    "参考答案：" + q.options[q.answer],
  ].join("\n");
}
