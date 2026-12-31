import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apply,
  profile,
  visible,
  makeQuiz,
  makeNote,
} from "../src/learning.ts";
const quiz = makeQuiz("植物", "水从哪里吸收？", ["叶", "根"], 1, "根毛吸水");
const time = new Date("2026-03-02T10:00:00Z");
test("first choice only, early success cannot clear a lapse, two scheduled passes can", () => {
  let rows = apply([], quiz, 1, time, 0);
  assert.equal(rows[0].wrong, 1);
  assert.equal(rows[0].picked, 0);
  assert.equal(rows[0].card.reps, 1);
  assert.ok(rows[0].card.due > time);
  assert.equal(apply(rows, quiz, 3, time, 1)[0].card.reps, 1);
  rows = apply(rows, quiz, 3, time, 1, 1);
  assert.equal(rows[0].streak, 0);
  for (let i = 1; i <= 2; i++) {
    rows = apply(rows, quiz, 3, rows[0].card.due, 1, rows[0].card.reps);
    assert.equal(rows[0].streak, i);
  }
  assert.equal(profile(rows, time).pending.length, 0);
  assert.equal(profile(rows, time).firstRight, 0);
  assert.equal(rows[0].picked, 0);
});
test("self rating never changes quiz accuracy; note updates invalidate old schedule", () => {
  const n = { id: "n", title: "笔记", version: 1 };
  const note = makeNote(n);
  const rows = apply(apply([], note, 1, time), quiz, 3, time, 1);
  assert.equal(profile(rows, time).firstRight, 1);
  assert.equal(profile(rows, time).quizzes.length, 1);
  assert.equal(profile(rows, time).due.length, 0);
  assert.equal(profile(rows, new Date(+time + 86400000)).due.length, 2);
  assert.equal(visible(rows, [n]).length, 2);
  assert.equal(visible(rows, [{ ...n, version: 2 }]).length, 1);
  assert.equal(visible(rows, []).length, 1);
});
test("repeated wrong answers reset recovery, stale review is rejected", () => {
  let rows = apply([], quiz, 1, time, 0);
  rows = apply(rows, quiz, 3, rows[0].card.due, 1, 1);
  assert.throws(() => apply(rows, quiz, 1, time, 0, 1));
  rows = apply(rows, quiz, 1, rows[0].card.due, 0, 2);
  assert.equal(rows[0].wrong, 2);
  assert.equal(rows[0].streak, 0);
  assert.equal(profile(rows, time).pending.length, 1);
});

test("two identical questions about different charts stay separate", () => {
  const make = (data) =>
    makeQuiz("图表", "上升了吗", ["是", "否"], 0, "趋势", data);
  assert.notEqual(make("3 5").id, make("2 3").id);
});

test("diagnostic hints explain observable differences without assigning a cause", async () => {
  const { hint } = await import("../src/learning.ts");
  const check = (a, b, q = "变化了多少？") =>
    hint(apply([], makeQuiz("题", q, [a, b], 1, ""), 1, time, 0)[0]);
  assert.match(check("增长 3 页", "减少 3 页"), /方向/);
  assert.match(check("3 米", "3 厘米"), /单位/);
  assert.match(check("3", "4"), /计算/);
  assert.match(check("甲", "乙", "以下不正确的是"), /否定/);
  assert.match(check("甲", "乙"), /区别/);
});
