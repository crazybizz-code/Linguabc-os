/** Batch 1 of docs/HOMEWORK-P0.md: an answer stays with its option, a band stays with IELTS. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyQuestion } from "../../src/lib/ai/draft.ts";
import { storedAnswers, storedGroups, storedQuestions, toDraftQuestion, withCourse, withoutGroupOption } from "../../src/lib/ai/draft-store.ts";
import { normalize } from "../../src/lib/ai/normalize.ts";
import { hasBand, tasksFor } from "../../src/lib/assessment/tasks.ts";
import { asScores, assessmentStatus, criterionMark, itemMark } from "../../src/lib/assessment/view.ts";
import { norm } from "../../src/lib/library/import.ts";

const mc = (options, answer) => ({ ...emptyQuestion("q1", "mc"), prompt: "The capital?", options, answer });

test("an empty option is left out and the answer moves with its option", () => {
  const q = mc(["Samarkand", " ", "Tashkent", "Bukhara"], 2);
  const [s] = storedQuestions([q]);
  assert.deepEqual(s.options, ["Samarkand", "Tashkent", "Bukhara"]);
  assert.equal(s.options[storedAnswers([q]).q1.answer], "Tashkent");
});
test("an empty option marked as correct is no answer, so saving is refused", () => {
  assert.equal(storedAnswers([mc(["a", "", "b"], 1)]).q1.answer, null);
});
test("choose several: every answer moves; every position of the empty line", () => {
  for (let blank = 0; blank < 5; blank++) {
    const options = ["a", "b", "c", "d"]; options.splice(blank, 0, "  ");
    const q = { ...emptyQuestion("q1", "multi"), prompt: "?", options, answers: [options.indexOf("b"), options.indexOf("d")] };
    const s = storedQuestions([q])[0], k = storedAnswers([q]).q1.answer;
    assert.deepEqual(k.map((i) => s.options[i]), ["b", "d"]);
  }
});
test("matching: the list's empty lines, numbered from another question", () => {
  const groups = [{ id: "g1", instructions: "", options: ["x", "", "y", "z"] }];
  const q = { ...emptyQuestion("q1", "matching"), prompt: "?", group: "g1", answer: 3 };
  assert.equal(storedGroups(groups, [q])[0].options[storedAnswers([q], 7, groups).q7.answer], "z");
});
test("taking an option out of a shared list keeps every other question's answer", () => {
  const m = (id, answer) => ({ ...emptyQuestion(id, "matching"), prompt: "?", group: "g1", answer });
  const d = { groups: [{ id: "g1", instructions: "", options: ["a", "b", "c", "d"] }, { id: "g2", instructions: "", options: ["p", "q", "r"] }],
    questions: [m("q1", 0), m("q2", 1), m("q3", 3), { ...m("q4", 2), group: "g2" }, mc(["1", "2", "3"], 2)] };
  const r = withoutGroupOption(d, "g1", 1);
  assert.deepEqual(r.questions.map((q) => q.answer), [0, null, 2, 2, 2]);
  assert.equal(r.groups[0].options[r.questions[2].answer], "d");
  assert.equal(d.groups[0].options.length, 4);   // the earlier state is not touched
});
test("what is saved opens again as it was", () => {
  const q = mc(["a", "", "b", "c"], 3);
  const back = toDraftQuestion(storedQuestions([q])[0], storedAnswers([q]).q1);
  assert.equal(back.options[back.answer], "c");
});
test("an AI draft with empty or repeated options keeps the right answer", () => {
  const raw = (q, groups) => normalize({ title: "T", groups, questions: [{ prompt: "?", ...q }] }, "reading", "B1").questions[0];
  let q = raw({ type: "mc", options: ["one", "", "two", "Two", "three"], answer: 4 });
  assert.equal(q.options[q.answer], "three");
  q = raw({ type: "mc", options: ["one", "", "two", "three"], key: "D" });
  assert.equal(q.options[q.answer], "three");
  q = raw({ type: "mc", options: ["one", "", "two"], answer: 1 });
  assert.equal(q.answer, null);
  q = raw({ type: "multi", options: ["one", "", "two", "three"], answers: [2, 3] });
  assert.deepEqual(q.answers.map((i) => q.options[i]), ["two", "three"]);
  const d = normalize({ title: "T", groups: [{ id: "g", instructions: "Match", options: ["", "x", "y", "z"] }], questions: [{ type: "matching", prompt: "?", group: "g", answer: 2 }, { type: "matching", prompt: "?", group: "g", key: "D" }] }, "reading", "B1");
  assert.deepEqual(d.questions.map((x) => d.groups[0].options[x.answer]), ["y", "z"]);
});

test("task types belong to a course; bands to IELTS tasks only", () => {
  assert.deepEqual(tasksFor("open", "general"), ["writing_practice"]);
  assert.deepEqual(tasksFor("speak", "general"), []);
  assert.deepEqual(tasksFor("open", "ielts_general"), ["writing_general_t1", "writing_t2", "writing_practice"]);
  assert.deepEqual(tasksFor("open", "ielts_academic"), ["writing_academic_t1", "writing_t2", "writing_practice"]);
  const t2 = { type: "open", task: "writing_t2" }, own = { type: "open", task: "writing_practice" }, gap = { type: "gap" };
  assert.equal(hasBand("ielts_academic", [t2, gap]), true);
  for (const [c, qs] of [["general", [t2]], [undefined, [t2]], ["ielts_academic", [t2, own]], ["ielts_academic", [{ type: "open" }]], ["ielts_academic", [gap]]]) assert.equal(hasBand(c, qs), false);
  const d = withCourse({ course: "ielts_academic", questions: [{ ...emptyQuestion("q1", "open"), task: "writing_academic_t1" }, { ...emptyQuestion("q2", "open"), task: "writing_t2" }] }, "ielts_general");
  assert.deepEqual([d.course, ...d.questions.map((q) => q.task)], ["ielts_general", undefined, "writing_t2"]);
});
test("a result without a band shows scores", () => {
  const t = (k, v = {}) => k.replace(/\{(\w+)\}/g, (_, x) => v[x]);
  const it = asScores({ band: 4.5, percent: 50, criteria: [{ name: "Lexical Resource", band: 4.5, comment: "c" }] });
  assert.equal(itemMark(it, t), "50%"); assert.equal(criterionMark(it.criteria[0]), "50%");
  assert.equal(itemMark({ band: 6 }, t), "estimated band 6.0");
  const v = { job: null, release: null, history: [], ai: { band: null, final: 50, flags: [] } };
  assert.doesNotMatch(assessmentStatus(v).text, /band/);
});
test("answers are read as the database reads them", () => {
  for (const [a, b] of [["Doesn’t", "doesn't"], ["O‘G‘IL", "o'g'il"], ["Ёлка", "елка"], ["1990–1995", "1990-1995"], ["café", "cafe"], ["‘library’", "library"], ["Привет, мир!", "привет мир"], ["мой", "мой"]]) assert.equal(norm(a), b);
});
