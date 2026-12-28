// Speaking and writing tests (0083): the editor's fields to stored questions,
// the Task 1 figures, and what the assessment engine sends and reserves.
import { test } from "node:test";
import { webm } from "./fixtures/webm.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blankExam, chartValues, examFigure, examinerLine, examProblem, examQuestions, parseTable, tableText } from "../../src/lib/exams.ts";
import { TOKENS_PER_SECOND, runAssessments } from "../../src/lib/assessment/engine.ts";
import { PROMPT_VERSION } from "../../src/lib/assessment/release.ts";
import { buildViews, FLAG_LABEL } from "../../src/lib/assessment/view.ts";
import { speaking } from "../../src/i18n/parts/speaking.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const talk = { ...blankExam("speaking"), title: "Travel", part1: "1. Do you travel?\n\n- Where do you live?", part2: "Describe a trip.\nYou should say:\n- where you went", part3: "Why do people travel?" };
const write = { ...blankExam("writing"), title: "Tourism", task1: "The table shows visitors.", task2: "Is tourism good? Write at least 250 words.", chart: "bar",
  table: "Year | Samarkand | Bukhara\n2015 | 210 | 180\n2025 | 1,540 | 390" };

test("a speaking test is Part 1, one card, Part 3, each with its time", () => {
  assert.equal(examProblem(talk), null);
  const q = examQuestions(talk);
  assert.deepEqual(q.map((x) => [x.id, x.type, x.task, x.max_seconds]), [["q1", "speak", "speaking_p1", 45], ["q2", "speak", "speaking_p1", 45], ["q3", "speak", "speaking_p2", 120], ["q4", "speak", "speaking_p3", 90]]);
  assert.equal(q[0].prompt, "Do you travel?", "list numbers are dropped");
  assert.match(q[2].prompt, /You should say:\n- where/, "the card keeps its lines");
  assert.match(examinerLine(q[2]), /one minute to think/); assert.equal(examinerLine(q[3]), "Why do people travel?");
  for (const gap of [{ title: "" }, { part1: " \n" }, { part2: "" }, { part3: "" }, { part1: Array(14).fill("Q?").join("\n") }]) assert.ok(examProblem({ ...talk, ...gap }), JSON.stringify(gap));
});

test("a writing test is Task 1 (with its figures) and Task 2, worth twice as much", () => {
  assert.equal(examProblem(write), null);
  const q = examQuestions(write);
  assert.deepEqual(q.map((x) => [x.task, x.marks]), [["writing_academic_t1", 10], ["writing_t2", 20]]);
  assert.deepEqual(q[0].data, { chart: "bar", columns: ["Year", "Samarkand", "Bukhara"], rows: [["2015", "210", "180"], ["2025", "1,540", "390"]] });
  assert.equal("data" in q[1], false);
  const general = examQuestions({ ...write, kind: "general" });
  assert.equal(general[0].task, "writing_general_t1"); assert.equal("data" in general[0], false, "a letter has no figures");
  assert.ok(examProblem({ ...write, table: "Year | A\n2015" }), "an uneven table");
  assert.ok(examProblem({ ...write, table: "Year | A\n2015 | many" }), "a chart needs numbers");
  assert.equal(examProblem({ ...write, chart: "table", table: "Year | A\n2015 | many" }), null);
});

test("a table can be pasted from a spreadsheet or typed", () => {
  const t = { columns: ["City", "2010", "2020"], rows: [["Bukhara", "5", "9"]] };
  assert.deepEqual(parseTable("City\t2010\t2020\nBukhara\t5\t9\n"), t);
  assert.deepEqual(parseTable("| City | 2010 | 2020 |\n|---|---|---|\n| Bukhara | 5 | 9 |"), t);
  assert.deepEqual(parseTable(tableText(t)), t);
  assert.equal(parseTable("only one line"), null);
  assert.deepEqual(chartValues(examFigure(write)), [[210, 180], [1540, 390]]);
  assert.equal(chartValues({ chart: "bar", columns: ["a", "b", "c", "d", "e"], rows: [["x", "1", "2", "3", "4"]] }), null, "four series are a table");
});

// the engine with everything around it faked
const TONE = new Uint8Array(readFileSync(new URL("fixtures/audio/chrome.webm", import.meta.url)));   // 2.2 seconds, from Chromium's recorder
async function engine(items, passage = null, file = TONE) {
  const seen = { starts: [], prompts: [], saved: [], sent: [] };
  let claimed = false;
  await runAssessments({
    log: () => {}, remove: async () => true, download: async () => file,
    rpc: async (fn, a) => {
      if (fn === "assessment_claim") { if (claimed) return { data: [], error: null }; claimed = true; return { data: [{ job: "j", token: "t", items: 6 }], error: null }; }
      if (fn === "assessment_input") return { data: { center_id: "c", submission_id: "s", level: "B2", skill: "writing", passage, answers_hash: "h", engine_version: PROMPT_VERSION, items, done: [] }, error: null };
      if (fn === "assessment_call_start") { seen.starts.push(a); return { data: { ok: true, call: seen.starts.length }, error: null }; }
      if (fn === "assessment_item_save") seen.saved.push(a);
      return { data: { ok: true, state: "completed" }, error: null };
    },
    ai: { configured: () => true, generateJson: async (parts) => {
      seen.prompts.push(parts[0].text); seen.sent.push(parts[1]);
      return { data: {}, usage: { model: "m", prompt: 1, completion: 1, reasoning: 0, audio: 0, cost: 0 } };
    } },
  }, { budgetMs: 60_000, maxJobs: 1 });
  return seen;
}

test("the assessor of Task 1 gets its figures, and of a written answer no audio is reserved", async () => {
  const s = await engine([{ id: "q1", type: "open", task: "writing_academic_t1", prompt: "The chart shows visitors.", answer: "Visitors rose. ".repeat(80), material: "Visitors\nYear | Samarkand\n2015 | 210", visual: { data: true, pictures: [], files: [], documents: 0 } }], "another text");
  assert.match(s.prompts[0], /2015 \| 210/); assert.doesNotMatch(s.prompts[0], /another text/);
  assert.equal("p_max_audio" in s.starts[0], false);
});

const spoken = [{ id: "q1", type: "speak", task: "speaking_p1", prompt: "Do you cook?", audio_path: "p.mp3" }];
test("a recording is reserved for as long as it really is, at the same audio price in the app and the database", async () => {
  const s = await engine(spoken);
  assert.equal(s.starts[0].p_max_audio, Math.ceil(2.16 * TOKENS_PER_SECOND));
  assert.equal(s.sent[0].inlineData.mimeType, "audio/webm", "named by what it is, not by its file name");
  assert.ok(s.starts[0].p_max_input - s.starts[0].p_max_audio < 7500, "the text fits one block");
  const full = await engine(spoken, null, webm(5000));   // 300 seconds
  assert.equal(full.starts[0].p_max_audio, 9600);
  const price = Number(/AUDIO_PRICE = ([\d.]+)/.exec(read("src/lib/ai/gemini.ts"))[1]);
  const sql = read("supabase/migrations/0083_speaking_exam.sql");
  assert.match(sql, new RegExp(`x\\.a \\* greatest\\(${price},`));
  assert.match(sql, /p_model, 17100, 4524, .* true, 9600\)/, "the claim holds as much as the call will");
});

test("a recording that is too long, or whose length cannot be read, is never sent", async () => {
  // an hour at a very low bit rate is under the 5 MB limit
  for (const [file, flag] of [[webm(60_000), "audio_too_long"], [webm(5100), "audio_too_long"], [new Uint8Array(4000), "unassessable"], [new Uint8Array(200), "no_audio"]]) {
    const s = await engine(spoken, null, file);
    assert.equal(s.starts.length + s.prompts.length, 0, flag);
    assert.deepEqual([s.saved[0].p_item, s.saved[0].p_flags], [null, [flag]]);
  }
});

test("the estimate and its warning reach the mentor's screen, and every text has both languages", () => {
  const v = buildViews([], [{ id: "a", submission_id: "s", version: 1, source: "ai", band: null, final_score: null, flags: ["incomplete"], feedback: null, items: {}, created_at: "2026-12-26", redacted_at: null,
    exam: { exam: "speaking", policy: "p", complete: false, missing: ["q4"], parts: [] } }], []).get("s");
  assert.deepEqual(v.ai.exam.missing, ["q4"]); assert.equal(v.ai.band, null);
  assert.ok(speaking[FLAG_LABEL.incomplete]);
  for (const [k, x] of Object.entries(speaking)) {
    assert.ok(x.uz && x.ru, k);
    for (const p of k.match(/\{\w+\}/g) ?? []) assert.ok(x.uz.includes(p) && x.ru.includes(p), `${k}: ${p}`);
  }
});
