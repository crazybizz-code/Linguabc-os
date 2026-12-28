import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { counts, handedIn, isReturned } from "../../src/lib/homework/status.ts";
import { BAND_BY_MARKS, buildViews, LEVEL_NOTE } from "../../src/lib/assessment/view.ts";
import { blankExam, examDraftOf, examQuestions, TEST_LABEL } from "../../src/lib/exams.ts";
import { storedAnswers, storedQuestions, toDraftQuestion } from "../../src/lib/ai/draft-store.ts";
import { emptyQuestion } from "../../src/lib/ai/draft.ts";
import { STARTERS } from "../../src/lib/ai/starters.ts";
import { LEVEL_CRITERIA, LEVEL_EXPECTS, MARK_LABEL } from "../../src/lib/assessment/levels.ts";
import { homeworkError } from "../../src/lib/homework/due.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("homework counts for the students it was set for, and what was handed in always counts", () => {
  const all = { audience: "group", withdrawn_at: null }, some = { audience: "students", withdrawn_at: null }, gone = { audience: "group", withdrawn_at: "2026-01-01" };
  assert.equal(counts(all, undefined), true);
  assert.equal(counts(some, undefined), false);
  assert.equal(counts(some, { status: "not_started" }), true);
  assert.equal(counts(gone, { status: "in_progress", attempt: 2 }), false);
  assert.equal(counts(gone, { status: "submitted" }), true);
  const back = { status: "in_progress", attempt: 2 };
  assert.ok(handedIn(back) && isReturned(back));
  assert.ok(!handedIn({ status: "in_progress", attempt: 1 }) && !isReturned({ status: "submitted", attempt: 2 }));
});

test("an AI result about the earlier answers is history once the work was returned", () => {
  const at = (n) => `2026-01-0${n}T00:00:00+00:00`;
  const job = (n) => ({ submission_id: "s", status: "done", hold_reason: null, last_error: null, requested_by: null, created_at: at(n) });
  const version = (n) => ({ id: `v${n}`, submission_id: "s", version: n, source: "ai", band: null, final_score: 50 + n, flags: [], feedback: null, items: {}, created_at: at(n), redacted_at: null });
  const release = { id: "r", submission_id: "s", kind: "approved", assessment_id: "v1", supersedes: null, created_at: at(1) };
  const before = buildViews([job(1)], [version(1)], [release]).get("s");
  assert.equal(before.ai.id, "v1"); assert.equal(before.release.id, "r");
  const after = buildViews([job(1)], [version(1)], [release], new Map([["s", at(2)]])).get("s");
  assert.equal(after.ai, null); assert.equal(after.release, null); assert.equal(after.job, null); assert.equal(after.history.length, 1);
  assert.equal(buildViews([job(1), job(3)], [version(1), version(3)], [release], new Map([["s", at(2)]])).get("s").ai.id, "v3");
});

test("editing or copying gives back exactly what was saved", () => {
  const q = (type, x) => ({ ...emptyQuestion("q", type), prompt: `A ${type}`, ...x });
  const qs = [q("mc", { options: ["a", "b", "c"], answer: 2, explanation: "why" }), q("multi", { options: ["a", "b", "c"], answers: [0, 2] }), q("tfng", { choice: "false" }), q("ynng", { choice: "yes" }),
    q("gap", { accepted: ["one", "two"], max_words: 4 }), q("sentence", { accepted: ["She doesn't know.", "She does not know."] }), q("open", { marks: 7, task: "writing_t2" }), q("speak", { max_seconds: 45, marks: 20 }), q("matching", { group: "g1", answer: 1 })];
  const groups = [{ id: "g1", instructions: "Match", options: ["x", "y"] }];
  const saved = [storedQuestions(qs), storedAnswers(qs, 1, groups)];
  const again = saved[0].map((x) => toDraftQuestion(x, saved[1][x.id]));
  assert.deepEqual([storedQuestions(again), storedAnswers(again, 1, groups)], saved);
});

test("a speaking or writing test opens again as it was written", () => {
  const speaking = { ...blankExam("speaking"), title: "T", level: "C1", part1: "Home?\nWork?", part2: "Describe a place\n- where", part3: "Cities?\nTravel?\nFuture?", seconds1: 30, seconds3: 120, followup2: "Would you go again?", followups3: "Why?\nFor example?" };
  const none = { ...speaking, followup2: "", followups3: "" };
  const table = { ...blankExam("writing"), title: "T", level: "B1", task1: "Describe", task2: "Discuss", chart: "bar", figureTitle: "Rain", unit: "mm", table: "Year | A\n2010 | 5\n2020 | 9" };
  const letter = { ...blankExam("writing"), title: "T", level: "B1", kind: "general", task1: "Write a letter", task2: "Discuss" };
  for (const d of [speaking, none, table, letter]) assert.deepEqual(examDraftOf(d.exam, d.title, d.level, examQuestions(d)), d);
});

test("database refusals are said in plain words", () => {
  assert.equal(homeworkError("due date must be in the future"), "The due date must be in the future.");
  assert.equal(homeworkError("forbidden"), "You don't have permission to do that.");
  assert.equal(homeworkError("This homework was withdrawn."), "This homework was withdrawn.");
  assert.equal(homeworkError('null value in column "x"'), "Something went wrong. Try again.");
});

test("every homework text has Uzbek and Russian", () => {
  const files = ["src/app/(staff)/homework/[id]/page.tsx", "src/app/(staff)/homework/[id]/manage.tsx", "src/app/(staff)/homework/[id]/manage-actions.ts", "src/app/(staff)/homework/page.tsx", "src/app/(staff)/homework/draft-row.tsx",
    "src/app/(staff)/homework/assignments/[id]/page.tsx", "src/app/(staff)/homework/assignments/[id]/archive.tsx", "src/app/(staff)/homework/library/[id]/assign.tsx", "src/app/(staff)/homework/new/save-bar.tsx",
    "src/app/(staff)/homework/new/drafting.tsx", "src/app/(staff)/homework/new/write/page.tsx", "src/app/(staff)/homework/new/exam/page.tsx", "src/app/(staff)/homework/new/exam/exam-form.tsx",
    "src/components/homework/action-button.tsx", "src/components/homework/attempts.tsx", "src/app/(portal)/portal-pages.tsx", "src/lib/homework/due.ts",
    "src/app/(staff)/homework/library/page.tsx", "src/app/(staff)/homework/library/tests/[id]/page.tsx", "src/app/(staff)/homework/[id]/criteria.tsx", "src/app/(staff)/homework/new/page.tsx",
    "src/components/library/test-preview.tsx", "src/components/assessment/test-result.tsx", "src/components/assessment/exam-estimate.tsx", "src/components/assessment/homework-result.tsx", "src/app/(staff)/homework/new/question-editor.tsx"];
  const keys = new Set(["Returned for correction", "To correct", "Set the whole test", "Set this part", "The students take it in the test screen, {n} minutes on the clock. Each part is played once.", "The students take it in the test screen, {n} minutes on the clock.",
    ...Object.values(TEST_LABEL), ...Object.values(MARK_LABEL), ...Object.values(LEVEL_CRITERIA).flat(), ...Object.values(LEVEL_EXPECTS).flatMap((x) => Object.values(x)), ...STARTERS.map((x) => x.label), LEVEL_NOTE, "Mixed", "Written answer", "practice estimate {band}", BAND_BY_MARKS]);
  for (const f of files) {
    const s = read(f);
    for (const m of s.matchAll(/\bt\((?:[^"()]*\?\s*)?("(?:[^"\\]|\\.)+")(?:\s*:\s*("(?:[^"\\]|\\.)+"))?/g)) for (const k of m.slice(1)) if (k) keys.add(JSON.parse(k));
    for (const m of s.matchAll(/(?:error: |return )"([A-Z][^"]+)"/g)) keys.add(m[1]);
  }
  for (const m of read("supabase/migrations/0099_homework_workflow.sql").matchAll(/raise exception '([A-Z](?:[^']|'')+)'/g)) keys.add(m[1].replaceAll("''", "'"));
  for (const m of read("supabase/migrations/0101_homework_ielts.sql").matchAll(/raise exception '([A-Z](?:[^'%]|'')+)'/g)) keys.add(m[1].replaceAll("''", "'"));
  for (const m of read("supabase/migrations/0102_homework_levels.sql").matchAll(/raise exception '([A-Z](?:[^'%]|'')+)'/g)) keys.add(m[1].replaceAll("''", "'"));
  for (const old of ["A writing test is Task 1 and then Task 2.", "A speaking test is Part 1 questions, one Part 2 card, then Part 3 questions."]) keys.delete(old);   // patched away
  keys.delete("That audio is already used by another assignment. Generate the audio again.");   // taken out by the migration
  assert.deepEqual([...keys].filter((k) => !uz[k] || !ru[k]), []);
});
