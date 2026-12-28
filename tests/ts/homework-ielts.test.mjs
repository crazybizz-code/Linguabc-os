// Batch 4 (0101): whole tests and their parts as homework, marks by criterion. The same cases as supabase/tests/49j.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_SPEAKING, handParts, handState, markByHand } from "../../src/lib/assessment/by-hand.ts";
import { hasBand, speakingIsWhole } from "../../src/lib/assessment/tasks.ts";
import { itemMark } from "../../src/lib/assessment/view.ts";
import { blankExam, chosenParts, examDraftOf, examParts, examProblem, examQuestions, isWhole, playedTo, testMinutes, testName } from "../../src/lib/exams.ts";
import { rubricFor } from "../../src/lib/assessment/rubrics.ts";

const S = { ...blankExam("speaking"), title: "Trips", part1: "Do you travel?", part2: "Describe a trip.", followup2: "Would you go again?", part3: "Why do people travel?", followups3: "For example?" };
const W = { ...blankExam("writing"), title: "Work", task1: "The chart shows…", task2: "Some people think…" };
const t = (k, v = {}) => k.replace(/\{(\w+)\}/g, (_, x) => v[x]);

test("a test can be all of Speaking or Writing, or some parts, and opens again as it was", () => {
  const tasks = (d) => examQuestions(d).map((q) => (q.followup ? `(${q.task})` : q.task));
  assert.deepEqual(tasks(S), ["speaking_p1", "speaking_p2", "(speaking_p3)", "speaking_p3", "(speaking_p3)"]);
  assert.deepEqual(tasks({ ...S, parts: ["1"] }), ["speaking_p1"]);
  assert.deepEqual(tasks({ ...S, parts: ["2"] }), ["speaking_p2", "(speaking_p3)"]);
  assert.deepEqual(tasks({ ...S, parts: ["3"] }), ["speaking_p3", "(speaking_p3)"]);
  assert.deepEqual([tasks({ ...W, parts: ["1"] }), tasks({ ...W, kind: "general", parts: ["1"] }), tasks({ ...W, parts: ["2"] })], [["writing_academic_t1"], ["writing_general_t1"], ["writing_t2"]]);
  // only what is set has to be there
  assert.equal(examProblem({ ...S, parts: ["2"], part1: "", part3: "" }), null);
  assert.match(examProblem({ ...S, parts: ["1"], part1: "" }) ?? "", /Part 1/);
  assert.equal(examProblem({ ...W, parts: ["2"], task1: "" }), null);
  assert.equal(examProblem({ ...W, parts: ["1"], task1: "" }), "Write Task 1.");
  for (const d of [S, { ...S, parts: ["2"] }, { ...S, parts: ["1", "3"] }, W, { ...W, parts: ["1"] }, { ...W, kind: "general", parts: ["2"] }]) {
    const again = examDraftOf(d.exam, d.title, d.level, examQuestions(d), d.kind === "general" ? "ielts_general" : "ielts_academic");
    assert.deepEqual(again.parts, d.parts); assert.equal(again.kind, d.kind); assert.deepEqual(tasks(again), tasks(d));
  }
  assert.equal(chosenParts("speaking", ["3", "1", "2"]), undefined); assert.deepEqual(chosenParts("speaking", ["3", "1"]), ["1", "3"]);
});

test("names and times of a test and its parts", () => {
  const p = (d) => examParts(examQuestions(d));
  assert.equal(testName("speaking", p(S), t), "Speaking test"); assert.equal(testName("speaking", p({ ...S, parts: ["2"] }), t), "Speaking test: Part 2");
  assert.equal(testName("writing", p({ ...W, kind: "general", parts: ["1"] }), t), "Writing test: Task 1"); assert.equal(testName("speaking", null, t), "Speaking test", "set before 0101");
  assert.deepEqual([["reading", null], ["listening", null], ["writing", p(W)], ["writing", p({ ...W, parts: ["1"] })], ["writing", p({ ...W, parts: ["2"] })], ["speaking", p(S)], ["speaking", p({ ...S, parts: ["2"] })]].map((x) => testMinutes(...x)), [60, 40, 60, 20, 40, 45, 25]);
  assert.ok(isWhole("reading", []) && !isWhole("speaking", ["speaking_p1", "speaking_p3"]));
});

test("a Speaking band needs all three parts; a follow-up is no part", () => {
  const qs = (parts) => examQuestions({ ...S, ...(parts ? { parts } : {}) });
  assert.ok(speakingIsWhole(qs())); assert.equal(hasBand("ielts_academic", qs()), true);
  for (const p of [["1"], ["2"], ["3"], ["1", "2"], ["2", "3"]]) assert.equal(hasBand("ielts_academic", qs(p)), false, String(p));
  for (const p of [["1"], ["2"]]) assert.equal(hasBand("ielts_academic", examQuestions({ ...W, parts: p })), true, "one writing task has its band");
  assert.equal(itemMark({ type: "speak", band: 6 }, t), "practice estimate 6.0"); assert.equal(itemMark({ type: "open", band: 6 }, t), "estimated band 6.0");
});

test("marks by criterion give the band and score the database gives", () => {
  const fill = (parts, by) => Object.fromEntries(parts.flatMap((p, i) => p.criteria.map((c, n) => [`${p.key}:${c}`, Array.isArray(by[i]) ? by[i][n] : by[i]])));
  const mark = (qs, by, course = "ielts_academic", auto) => { const parts = handParts(course, qs); return markByHand(qs, parts, fill(parts, by), {}, auto); };
  const w = examQuestions(W), one = examQuestions({ ...W, parts: ["1"] });
  assert.deepEqual(handParts("ielts_academic", w).map((p) => [p.label, p.criteria[0], p.weight]).map((x) => x.slice(1)), [["Task Achievement", 1], ["Task Response", 2]]);
  for (const [a, b, band] of [[7, 6, 6], [5, 6.5, 6], [6, 7.5, 7], [9, 9, 9], [4.5, 6, 5.5], [0, 0, 0]]) assert.equal(mark(w, [a, b]).band, band);
  assert.equal(mark(w, [[5, 5, 5, 6], [7, 7, 7, 7]]).band, 6, "101i");
  assert.equal(mark(one, [[6, 6, 6, 5]]).band, 5.5);
  assert.equal(mark(examQuestions(S), [[6, 6, 7, 7]]).band, 6.5);
  const part = mark(examQuestions({ ...S, parts: ["2"] }), [[5, 6, 6, 7]]);
  assert.equal(part.band, null, "no Speaking band for a part"); assert.deepEqual([Object.keys(part.items), part.score], [[ALL_SPEAKING], 66.67]);
  // automatic questions count towards the score, as they do in the database
  assert.equal(mark(one, [6], "ielts_academic", { earned: 0, total: 10 }).score, 33.34);
  assert.equal(mark(one, [6], "ielts_academic", { earned: 10, total: 10, weight: 40 }).score, 80);
  assert.equal(markByHand(w, handParts("ielts_academic", w), { ...fill(handParts("ielts_academic", w), [6, 6]), [`${w[0].id}:Lexical Resource`]: undefined }), null, "nothing until every criterion is there");
  for (const [c, qs] of [["general", w], ["ielts_academic", [{ id: "a", type: "open", task: "writing_practice", prompt: "x" }]]]) assert.ok(handParts(c, qs).every((p) => p.level), "no IELTS task: marks for the level");
  const r = markByHand(w, handParts("ielts_academic", w), fill(handParts("ielts_academic", w), [6, 7]), { [w[1].id]: " Clear. " });
  const back = handState(r.items); assert.deepEqual([back.bands, back.feedback], [fill(handParts("ielts_academic", w), [6, 7]), { [w[1].id]: "Clear." }], "opens again as it was");
});

test("the criteria have the names the database checks", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/0101_homework_ielts.sql", import.meta.url), "utf8");
  const fn = sql.slice(sql.indexOf("function app.task_criteria"), sql.indexOf("$$;", sql.indexOf("function app.task_criteria")));
  for (const task of ["writing_academic_t1", "writing_general_t1", "writing_t2", "speaking_p1", "speaking_p2", "speaking_p3"]) for (const { name } of rubricFor(task).criteria) assert.ok(fn.includes(name), name);
});

test("a recording opened again goes on where it would be now", () => {
  const d = [100, 200, 50, 80];
  assert.deepEqual([0, 99, 101, 103, 150, 400, 420].map((s) => playedTo(d, s)), [{ part: 0, at: 0 }, { part: 0, at: 99 }, { part: 1, at: 0 }, { part: 1, at: 0 }, { part: 1, at: 47 }, { part: 3, at: 41 }, { part: 3, at: 61 }]);
  assert.equal(playedTo(d, 440), null); assert.deepEqual(playedTo(d, -5), { part: 0, at: 0 });
});


test("0104: right answers come first, and no band is called an IELTS score", async () => {
  const { rawAndBand, practiceNotes, GENERAL_NOTE, PRACTICE_NOTE } = await import("../../src/lib/practice-band.ts");
  assert.equal(rawAndBand(6.5, 31, 40), "31/40 · ≈6.5"); assert.equal(rawAndBand("7", null, null), "7.0"); assert.equal(rawAndBand(null, 0, 40), "0/40"); assert.equal(rawAndBand(null), "—");
  assert.equal(practiceNotes((k) => k), PRACTICE_NOTE); assert.ok(practiceNotes((k) => k, true).endsWith(GENERAL_NOTE)); assert.match(PRACTICE_NOTE, /not official/); assert.match(GENERAL_NOTE, /right answers first/);
});
