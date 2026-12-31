import {
  progress,
  groupTopics,
  hint,
  type Link,
  type Entry,
} from "./learning.ts";
import type { MindMapGraph } from "./api";

export function mapTopics(
  rows: Entry[],
  graph: MindMapGraph | undefined,
  now: Date,
  names: string[] = [],
) {
  const groups = groupTopics(rows);
  for (const n of names) {
    if (n && !groups.has(n)) groups.set(n, []);
  }
  for (const node of graph?.nodes ?? []) {
    const name = node.label.trim();
    if (name && node.kind !== "root" && !groups.has(name)) groups.set(name, []);
  }
  return new Map(
    Array.from(groups, ([topic, items]) => {
      const { quizzes, pending: weak, due, firstRight } = progress(items, now);
      const state = !items.length
        ? "未测"
        : weak.length
          ? "待巩固"
          : due.length
            ? "到期"
            : !quizzes.length
              ? "仅自评"
              : quizzes.length < 2
                ? "初测"
                : "已通过";
      return [
        topic,
        {
          topic,
          items,
          quizzes,
          weak,
          due,
          state,
          right: firstRight,
        },
      ] as const;
    }),
  );
}

function chain(links: Link[], goal: string) {
  const parents = new Map(links);
  const seen = new Set<string>();
  let cur: string | undefined = goal;
  while (cur) {
    if (seen.has(cur)) throw Error("先修关系不能形成循环。");
    seen.add(cur);
    cur = parents.get(cur);
  }
  return [...seen].reverse();
}
export function setParent(links: Link[], goal: string, parent: string) {
  const next = links.filter(([child]) => child !== goal);
  if (parent) next.push([goal, parent]);
  chain(next, goal);
  return next;
}

export function planLesson(
  topics: ReturnType<typeof mapTopics>,
  goal: string,
  links: Link[],
) {
  const path = chain(
    links.filter(([a, b]) => topics.has(a) && topics.has(b)),
    goal,
  );
  const topic =
    path.find((name) => topics.get(name)?.state !== "已通过") ?? goal;
  const { due, weak, quizzes, state } = topics.get(topic)!;
  const missed = weak[0];
  const strategy = due.length
    ? "review"
    : missed
      ? "repair"
      : state === "已通过"
        ? "transfer"
        : "probe";
  const reason = due.length
    ? "先回忆到期内容，评分后重新判断。"
    : missed
      ? "有未巩固的错题，先辨析易混点。"
      : quizzes.length === 0
        ? "尚无客观作答，先用基础题定位起点。"
        : quizzes.length === 1
          ? "只有一道首答记录，换题复测。"
          : "已有两道以上练习且无待巩固项，尝试迁移。";
  const focus = missed
    ? [
        missed.reason,
        hint(missed),
        "上次错选：" + missed.options[missed.picked!],
      ]
        .filter(Boolean)
        .join(" ")
        .slice(0, 500)
    : "";
  return { topic, path, strategy, reason, focus, due } as const;
}
