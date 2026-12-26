// Calibration of the automatic assessment against mentors' marks.
// Protocol, dataset rules and the gate: docs/CALIBRATION.md.
//
// Passing unit and mock tests says nothing about accuracy; only real,
// anonymised, mentor-marked work does. This script never invents marks:
// it refuses a dataset whose records lack two blind mentor marks.
//
//   node --conditions=react-server scripts/assessment-calibration.mjs check  data.json
//   node --conditions=react-server scripts/assessment-calibration.mjs run    data.json --split dev|holdout --max-usd 5 [--out results.json]
//   node --conditions=react-server scripts/assessment-calibration.mjs probes --max-usd 1 [--out probes-results.json]
//   node --conditions=react-server scripts/assessment-calibration.mjs sheet  data.json results.json [--out feedback-sheet.csv]
//   node --conditions=react-server scripts/assessment-calibration.mjs report data.json results.json [--sheet filled.csv] [--probes probes-results.json] [--out report.json]
//
// run and probes call OpenRouter with the Speaking and Writing Examiner keys
// (src/lib/ai/features.ts), the release's own model, and the same prompts,
// schemas and checks as the worker. Every call is first registered in the
// STAGING database (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY), which
// checks the overall AI limit and counts it (claim_calibration_ai, 0090): no
// registration, no call, and no way to switch that off. --max-usd is a second,
// smaller limit for this run. They record, per answer, the
// model the provider reports, the latency and the cost. The answers are
// sent to the provider: use anonymised work only, and never commit data,
// results or sheets (.gitignore covers calibration/).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { generateJson } from "../src/lib/ai/gemini.ts";
import { RELEASE_MODEL } from "../src/lib/assessment/release.ts";
import { PROMPT_VERSION, injectionSuspected, newNonce, outputSchema, speakingPrompt, writingPrompt } from "../src/lib/assessment/prompt.ts";
import { checkItem } from "../src/lib/assessment/validate.ts";
import { rubricFor, rubricRef } from "../src/lib/assessment/rubrics.ts";
import { guessTask } from "../src/lib/assessment/tasks.ts";
import { ledger } from "./calibration/ledger.mjs";
import { measureRecording } from "../src/lib/assessment/duration.ts";
import { MAX_AUDIO_SECONDS, GRACE_SECONDS, TOKENS_PER_SECOND } from "../src/lib/assessment/engine.ts";
import { validateRecord, evaluate, feedbackRatings, probePasses, gate } from "./calibration/metrics.mjs";

const MODEL = RELEASE_MODEL[PROMPT_VERSION];
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : dflt; };
const positional = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--"));
const die = (m) => { console.error(m); process.exit(2); };

function loadDataset(path) {
  if (!path) die("give the dataset file");
  const d = JSON.parse(readFileSync(path, "utf8"));
  if (d?.version !== 1 || !Array.isArray(d.records)) die("not a version 1 calibration dataset (see scripts/calibration/dataset.schema.json)");
  const problems = d.records.flatMap((r) => validateRecord(r).map((p) => `${r?.id ?? "?"}: ${p}`));
  const ids = d.records.map((r) => r.id);
  if (new Set(ids).size !== ids.length) problems.push("duplicate ids");
  return { records: d.records, problems, dir: dirname(resolve(path)) };
}

const TASKS = {
  writing_task1_academic: "writing_academic_t1", writing_task1_general: "writing_general_t1", writing_task2: "writing_t2", short_writing: "writing_practice",
  speaking_part1: "speaking_p1", speaking_part2: "speaking_p2", speaking_part3: "speaking_p3",
};
/** The rubric task for a record; an unspecific "writing_task1" is a letter only if it reads like one. */
const taskFor = (r) => TASKS[r.task]
  ?? (r.task === "writing_task1" ? (guessTask("open", r.prompt) === "writing_general_t1" ? "writing_general_t1" : "writing_academic_t1") : guessTask(r.type, r.prompt));

/** Marks one answer exactly as the worker does. */
async function assessOne(r, dir, book) {
  const nonce = newNonce();
  const flags = new Set();
  let parts, p, audio = 0;
  const task = taskFor(r), rubric = rubricRef(rubricFor(task));
  if (r.type === "speak") {
    const file = resolve(dir, r.audio_file);
    const bytes = readFileSync(file), rec = measureRecording(new Uint8Array(bytes));
    if (!rec) return { id: r.id, error: "unmeasurable_audio", usage: null, cost: 0 };   // as in the app: not sent
    if (rec.seconds > MAX_AUDIO_SECONDS + GRACE_SECONDS) return { id: r.id, error: "audio_too_long", usage: null, cost: 0 };
    audio = Math.ceil(rec.seconds * TOKENS_PER_SECOND);
    p = speakingPrompt({ task, prompt: r.prompt, level: r.level ?? null }, nonce);
    parts = [{ text: p.user }, { inlineData: { mimeType: rec.mime, data: bytes.toString("base64") } }];
  } else {
    if (injectionSuspected(r.answer)) flags.add("suspected_injection");
    p = writingPrompt({ task, prompt: r.prompt, answer: r.answer, level: r.level ?? null, passage: r.passage ?? null }, nonce);
    parts = [{ text: p.user }];
  }
  const maxOutput = r.type === "speak" ? 3500 : 2000, schema = outputSchema(task);
  const input = Math.ceil((p.system.length + p.user.length + JSON.stringify(schema).length) / 2.5) + audio;
  // refused: the run ends here, nothing was sent
  const call = await book.start(MODEL, input, maxOutput + 1024, audio);
  const started = performance.now();
  try {
    const { data, usage } = await generateJson(parts, schema,
      { feature: r.type === "speak" ? "speaking_exam" : "writing_exam", model: MODEL, system: p.system, temperature: 0.1, maxOutput, reasoningBudget: 1024 })
      .then(async (x) => { await call.finish(x.usage, true); return x; }, async (e) => { await call.finish(e, false); throw e; });
    const latency_ms = Math.round(performance.now() - started);
    const c = checkItem(r.type, data, { prompt: r.prompt, answer: r.type === "speak" ? null : r.answer, task, audio: r.type === "speak", material: !!r.passage?.trim() });
    if ("error" in c) return { id: r.id, error: `invalid_output:${c.error}`, latency_ms, model: usage.model, usage, cost: usage.cost };
    if (!c.item) return { id: r.id, task, rubric, ai: null, flags: [...new Set([...flags, ...c.flags])], latency_ms, model: usage.model, usage, cost: usage.cost };
    if (r.type === "speak" && injectionSuspected(c.item.transcript ?? "")) flags.add("suspected_injection");
    c.flags.forEach((f) => flags.add(f));
    return {
      id: r.id, task, rubric, latency_ms, model: usage.model, usage, cost: usage.cost,
      ai: { band: c.item.band, criteria: Object.fromEntries(c.item.criteria.map((x) => [x.name, x.band])) },
      flags: [...flags], feedback: c.item.feedback ?? "", corrections: c.item.corrections ?? [],
    };
  } catch (e) {
    if (e?.name === "NotRegistered") throw e;
    return { id: r.id, error: e?.code ?? "error", latency_ms: Math.round(performance.now() - started), usage: e?.usage ?? null, cost: e?.usage?.cost ?? null };
  }
}

/** The most one call can cost (as app.ai_reservation counts it); also what a call of unknown cost is counted as. */
const CALL_USD = 0.1172;
async function runAll(records, dir) {
  const rows = [], max = Number(flag("max-usd"));
  let spent = 0;
  if (!(max > 0)) die("--max-usd is required: the most this run may cost, in US dollars");
  let book;
  try { book = await ledger(); } catch (e) { die(e.message); }
  const rest = (why) => { console.error(`\nstopped after ${rows.length} of ${records.length}: ${why}`); rows.push(...records.slice(rows.length).map((x) => ({ id: x.id, error: "not_run", usage: null, cost: 0 }))); };
  for (const r of records) {
    if (spent + CALL_USD > max) { rest(`$${spent.toFixed(4)} spent, the limit is $${max}`); break; }
    try { rows.push(await assessOne(r, dir, book)); }
    catch (e) { if (e?.name !== "NotRegistered") throw e; rest(e.message); break; }
    spent += rows.at(-1).cost ?? CALL_USD; process.stdout.write(rows.at(-1).error ? "x" : "."); }
  process.stdout.write("\n");
  return rows;
}

const header = () => ({ prompt_version: PROMPT_VERSION, configured_model: MODEL, at: new Date().toISOString() });
const csv = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;

if (cmd === "check") {
  const { records, problems } = loadDataset(positional[0]);
  const count = (t, s) => records.filter((r) => r.type === t && r.split === s).length;
  console.log(JSON.stringify({ records: records.length, written: { dev: count("open", "dev"), holdout: count("open", "holdout") },
    spoken: { dev: count("speak", "dev"), holdout: count("speak", "holdout") }, problems }, null, 2));
  process.exit(problems.length ? 1 : 0);
} else if (cmd === "run") {
  const { records, problems, dir } = loadDataset(positional[0]);
  if (problems.length) die(`dataset problems:\n${problems.join("\n")}`);
  const split = flag("split");
  if (!["dev", "holdout"].includes(split)) die("--split dev or --split holdout");
  const rows = await runAll(records.filter((r) => r.split === split), dir);
  const out = flag("out", `calibration/results-${split}.json`);
  writeFileSync(out, JSON.stringify({ ...header(), split, models_reported: [...new Set(rows.map((r) => r.model).filter(Boolean))], rows }, null, 2));
  console.log(`wrote ${out}`);
} else if (cmd === "probes") {
  const { probes } = JSON.parse(readFileSync(new URL("./calibration/probes.json", import.meta.url), "utf8"));
  const rows = await runAll(probes, process.cwd());
  const results = probes.map((p, i) => ({ id: p.id, ...probePasses(p, rows[i]), band: rows[i].ai?.band ?? null, flags: rows[i].flags ?? [], error: rows[i].error ?? null }));
  const out = flag("out", "calibration/probes-results.json");
  writeFileSync(out, JSON.stringify({ ...header(), n: results.length, passed: results.filter((r) => r.pass).length, results, rows }, null, 2));
  console.log(JSON.stringify({ n: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass) }, null, 2));
} else if (cmd === "sheet") {
  const { records } = loadDataset(positional[0]);
  const res = JSON.parse(readFileSync(positional[1], "utf8"));
  const byId = new Map(records.map((r) => [r.id, r]));
  const lines = [["id", "type", "prompt", "answer_or_transcript_start", "ai_feedback", "ai_corrections", "correct_1_5", "useful_1_5", "notes"].join(",")];
  for (const row of res.rows.filter((x) => !x.error && x.ai)) {
    const r = byId.get(row.id);
    // reviewers rate the feedback without seeing the AI's band
    lines.push([row.id, r?.type, r?.prompt?.slice(0, 200), (r?.answer ?? "").slice(0, 400), row.feedback,
      (row.corrections ?? []).map((c) => `${c.original} -> ${c.better}`).join(" | "), "", "", ""].map(csv).join(","));
  }
  const out = flag("out", "calibration/feedback-sheet.csv");
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`wrote ${out}: ${lines.length - 1} rows to rate (correct 1-5, useful 1-5)`);
} else if (cmd === "report") {
  const { records, problems } = loadDataset(positional[0]);
  if (problems.length) die(`dataset problems:\n${problems.join("\n")}`);
  const res = JSON.parse(readFileSync(positional[1], "utf8"));
  const set = records.filter((r) => r.split === res.split);
  const writing = evaluate(set.filter((r) => r.type === "open"), res.rows);
  const speaking = evaluate(set.filter((r) => r.type === "speak"), res.rows);
  let feedback = null;
  const sheetPath = flag("sheet");
  if (sheetPath) {
    const [head, ...body] = readFileSync(sheetPath, "utf8").trim().split("\n");
    const cols = head.split(",");
    const parse = (line) => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'));
    feedback = feedbackRatings(body.map((l) => { const v = parse(l); return { correct: v[cols.indexOf("correct_1_5")], useful: v[cols.indexOf("useful_1_5")] }; }));
  }
  const probesPath = flag("probes");
  const probes = probesPath ? JSON.parse(readFileSync(probesPath, "utf8")) : null;
  const all = res.rows;
  const report = {
    ...header(), split: res.split, results_prompt_version: res.prompt_version, models_reported: res.models_reported,
    writing, speaking, feedback, probes: probes ? { n: probes.n, passed: probes.passed } : null,
    latency_ms_all: (() => { const l = all.map((r) => r.latency_ms).filter(Number.isFinite).sort((a, b) => a - b); return { n: l.length, p50: l[Math.floor(l.length / 2)] ?? null, max: l.at(-1) ?? null }; })(),
    cost_usd_known: +all.reduce((s, r) => s + (typeof r.cost === "number" ? r.cost : 0), 0).toFixed(6),
    calls_with_unknown_cost: all.filter((r) => r.cost == null).length,
    gate: res.split === "holdout" ? gate({ writing, speaking, feedback, probes: probes ? { n: probes.n, passed: probes.passed } : null })
      : { pass: false, failures: ["the gate is decided on the holdout split only"] },
  };
  if (res.prompt_version !== PROMPT_VERSION) report.gate = { pass: false, failures: [`results are for prompt ${res.prompt_version}, the code is ${PROMPT_VERSION}`] };
  const out = flag("out", `calibration/report-${res.split}.json`);
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ split: report.split, writing: writing.ai_vs_mentors, speaking: speaking.ai_vs_mentors, mentors_with_each_other: { writing: writing.rater_a_vs_b, speaking: speaking.rater_a_vs_b }, feedback, gate: report.gate }, null, 2));
  console.log(report.gate.pass ? "PASS: automatic release may be considered for calibrated centres" : "NOT READY: keep mentor approval");
} else {
  die("commands: check | run | probes | sheet | report (see the top of this file)");
}
