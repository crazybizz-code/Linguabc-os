// Calibration of the automatic assessment against mentors' marks.
// Protocol, dataset rules and the gate: docs/CALIBRATION.md.
//
// Passing unit and mock tests says nothing about accuracy; only real,
// anonymised, mentor-marked work does. This script never invents marks: it
// refuses a dataset whose records lack two blind mentor marks, and a report
// on the answers of a stand-in AI can never pass.
//
//   node --conditions=react-server scripts/assessment-calibration.mjs <command>
//
//   check   data.json                            what is missing or not allowed
//   prepare data.json --seed WORD [--people 2]   splits at random, and the two mentors' blind sheets (2: four mentors, half a sheet each)
//   marks   data.json A=a.csv,a2.csv B=b.csv     puts the filled sheets into the dataset
//   run     data.json --split dev|holdout --max-usd 2 [--candidate terra] [--repeat 10] [--first 12] [--add results.json]
//   probes  --max-usd 1 [--candidate terra] [--file recordings.json]
//   sheet   data.json results.json               the AI's comments, for the mentors to rate
//   report  data.json results.json [--sheet filled.csv] [--probes probes-results.json]
//   compare data.json results-1.json results-2.json ...
//
// --first: only so many answers of each kind, spread over the tasks (screening).
// --add: results of the same run: what is in them is not paid for again. A run
// saves after every answer, so one that broke off goes on with --add as well.
// The holdout set serves one set-up for each kind of work, once. Another one
// is refused, or runs with --not-for-gate and can then never pass.
//
// --candidate: a set-up from src/lib/assessment/candidates.ts ("sol", "terra",
// "sonnet", "mistral"; for speaking "azure+terra", "voxtral+mistral", ...).
// Without it, the release the app has. Both are run by the app's own code.
//
// run and probes send answers to the providers with the Speaking and Writing
// Examiner keys (src/lib/ai/features.ts). Every paid call is first registered
// in the STAGING database (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY),
// Azure's too, which checks the overall AI limit and counts it
// (claim_calibration_ai, 0090): no registration, no call, and no way to
// switch that off. --max-usd is a second, smaller limit for this run. Use
// anonymised work only, and never commit data, results or sheets
// (.gitignore covers calibration/).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { analyseSpeech } from "../src/lib/ai/azure-speech.ts";
import { generateJson } from "../src/lib/ai/gemini.ts";
import { routeOf } from "../src/lib/ai/routes.ts";
import { candidate, CANDIDATE_VERSION } from "../src/lib/assessment/candidates.ts";
import { ENGINES } from "../src/lib/assessment/engines.ts";
import { PROMPT_VERSION } from "../src/lib/assessment/release.ts";
import { rubricFor, rubricRef } from "../src/lib/assessment/rubrics.ts";
import { toWav } from "../src/lib/assessment/speech/convert.ts";
import { TOKENS_PER_SECOND } from "../src/lib/assessment/providers.ts";
import { AZURE_MODEL } from "../src/lib/assessment/speech/providers.ts";
import { guessTask } from "../src/lib/assessment/tasks.ts";
import { ledger } from "./calibration/ledger.mjs";
import { compare, evaluate, feedbackRatings, gate, GATE, homeworkShortcomings, assignSplits, probePasses, shortcomings, shuffled, validateRecord } from "./calibration/metrics.mjs";
import { markingPage } from "./calibration/page.mjs";
import { addMarks, cell, mentorSheets, parseCsv } from "./calibration/sheets.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : dflt; };
const positional = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--"));
const die = (m) => { console.error(m); process.exit(2); };
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJson = (p, v) => { mkdirSync(dirname(resolve(p)), { recursive: true }); writeFileSync(`${p}.part`, JSON.stringify(v, null, 2)); renameSync(`${p}.part`, p); };

/** What marks the answers: a candidate, or the app's own release. */
const NAME = flag("candidate") ?? PROMPT_VERSION;
const SETUP = (() => {
  const c = flag("candidate");
  if (c === undefined) return { ...ENGINES.find((e) => e.version === PROMPT_VERSION), made_with: PROMPT_VERSION };
  const found = candidate(c);
  if (!found) die(`"${c}" is not a candidate (src/lib/assessment/candidates.ts)`);
  return { ...found, made_with: CANDIDATE_VERSION };
})();
const PARTS = [SETUP.writing && "writing", SETUP.speaking && "speaking"].filter(Boolean);

function loadDataset(path, needMarks = true) {
  if (!path) die("give the dataset file");
  const d = readJson(path);
  if (d?.version !== 1 || !Array.isArray(d.records)) die("not a version 1 calibration dataset (see scripts/calibration/dataset.schema.json)");
  const problems = d.records.flatMap((r) => validateRecord(needMarks ? r : { split: "dev", ...r }, needMarks).map((p) => `${r?.id ?? "?"}: ${p}`));
  const ids = d.records.map((r) => r.id), dir = dirname(resolve(path));
  if (new Set(ids).size !== ids.length) problems.push("duplicate ids");
  for (const r of d.records) if (r.type === "speak" && r.audio_file && !existsSync(resolve(dir, r.audio_file))) problems.push(`${r.id}: ${r.audio_file} is not there`);
  return { file: d, records: d.records, problems, dir };
}
const strict = (path) => { const d = loadDataset(path); if (d.problems.length) die(`dataset problems:\n${d.problems.join("\n")}`); return d; };
/** The work that was marked and the split: results of another dataset are refused. */
const fingerprint = (records) => createHash("sha256").update(JSON.stringify(records.map((r) => [r.id, r.split, r.type, r.task, r.prompt, r.passage, r.answer]).sort())).digest("hex").slice(0, 16);
const totals = (records) => ({ written: records.filter((r) => r.type === "open").length, spoken: records.filter((r) => r.type === "speak").length });

const TASKS = {
  writing_task1_academic: "writing_academic_t1", writing_task1_general: "writing_general_t1", writing_task2: "writing_t2", short_writing: "writing_practice",
  speaking_part1: "speaking_p1", speaking_part2: "speaking_p2", speaking_part3: "speaking_p3",
};
/** The rubric task for a record; an unspecific "writing_task1" is a letter only if it reads like one. */
const taskFor = (r) => TASKS[r.task]
  ?? (r.task === "writing_task1" ? (guessTask("open", r.prompt) === "writing_general_t1" ? "writing_general_t1" : "writing_academic_t1") : guessTask(r.type, r.prompt));

/** Azure names no price with its answer: the one in the database's list (0091), per million audio tokens. */
const AZURE_PER_MTOK = 11.285;
/** The most a call can cost, at least $0.05 as the database counts it. Also what a call of unknown cost is counted as. */
function most(c) {
  const p = routeOf(c.model)?.maxPrice;
  return Math.max(0.05, c.model === AZURE_MODEL ? (c.audio * AZURE_PER_MTOK) / 1e6 : p ? (c.input * p.prompt + c.output * p.completion + c.audio * 7) / 1e6 : 0.1172);
}
class Limit extends Error { name = "NotRegistered"; }

/** Marks one answer with the app's own code; only the registering of a call differs (./calibration/ledger.mjs). */
async function assessOne(r, dir, book, money) {
  const task = taskFor(r), rubric = rubricRef(rubricFor(task)), models = new Set(), usages = [];
  let cost = 0, unknown = false, began = 0;
  const spend = (c, u, failed) => {   // u: the usage, or the error the call ended with
    const x = failed ? u?.usage : u, none = failed && !x && u?.chargeUnknown !== true && typeof u?.code === "string";
    const usd = none ? 0 : c.model === AZURE_MODEL && x && !x.unknown ? (x.audio * AZURE_PER_MTOK) / 1e6 : x?.unknown ? null : x?.cost ?? null;
    // for the real price of a workload: tokens, reasoning, length of the recording, tries, time and cost of each call
    usages.push({ ...(x ?? { model: c.model, cost: usd }), ...(c.audio ? { seconds: c.audio / TOKENS_PER_SECOND } : {}), ms: Math.round(performance.now() - began), ...(failed ? { failed: u?.code ?? "error" } : {}) });
    if (x) models.add(x.model);
    if (usd == null) unknown = true; else cost += usd;
    money.spent += usd ?? most(c);
  };
  const call = async (c) => {
    if (money.spent + most(c) > money.max) throw new Limit(`$${money.spent.toFixed(4)} spent, the limit is $${money.max}`);
    const open = await book.start(c.model, c.input, c.output, c.audio);   // refused: the run ends here, nothing was sent
    let x; began = performance.now();
    try { x = await c.send(); } catch (e) { spend(c, e, true); await open.finish(e, false); throw e; }
    spend(c, x.usage, false); await open.finish(x.usage, true);
    return x.data;
  };
  const started = performance.now();
  const row = (more) => ({ id: r.id, task, rubric, latency_ms: Math.round(performance.now() - started), model: [...models].join(" + ") || null, usage: usages, cost: unknown ? null : cost, ...more });
  try {
    const spoken = r.type === "speak", about = { task, prompt: r.prompt, level: r.level ?? null };
    const m = spoken
      ? await SETUP.speaking.mark({ feature: "speaking_exam", ...about, file: new Uint8Array(readFileSync(resolve(dir, r.audio_file))) }, { generateJson, speech: analyseSpeech, toWav }, call)
      : await SETUP.writing.mark({ feature: "writing_exam", ...about, answer: r.answer, passage: r.passage ?? null }, { generateJson }, call);
    const heard = m.evidence?.pronunciation;
    return row({
      ai: m.item ? { band: m.item.band, criteria: Object.fromEntries(m.item.criteria.map((x) => [x.name, x.band])) } : null,
      flags: m.flags, feedback: m.item?.feedback ?? "", corrections: m.item?.corrections ?? [],
      ...(m.partial ? { partial: m.partial } : {}), ...(heard?.scores ? { speech_scores: heard.scores } : {}),
      ...(m.item || m.partial || m.evidence ? {} : { error: "not_marked" }),
    });
  } catch (e) {
    if (e?.name === "NotRegistered") throw e;
    return row({ error: e?.code === "invalid_output" ? `invalid_output:${e.message}` : e?.code ?? "error" });
  }
}

/** Failures of the service, not of the marking: asked again with --add. An unusable answer is a result and stays. */
const AGAIN = new Set(["not_run", "ai_busy", "ai_timeout", "ai_credits", "ai_auth", "ai_unconfigured", "ai_error"]);
const rowKey = (r) => `${r.id}#${r.again ?? 1}`;

async function runAll(records, dir, { had = [], save = () => {} } = {}) {
  const old = new Map(had.map((r) => [rowKey(r), r])), rows = [], money = { spent: 0, max: Number(flag("max-usd")) };
  if (!(money.max > 0)) die("--max-usd is required: the most this run may cost, in US dollars");
  let book;
  try { book = await ledger(); } catch (e) { die(e.message); }
  for (const r of records) {
    const before = old.get(rowKey(r));
    if (before && !AGAIN.has(before.error)) { rows.push(before); continue; }
    try {
      const row = { ...await assessOne(r, dir, book, money), ...(r.again ? { again: r.again } : {}) };
      const earlier = [...(before?.earlier ?? []), ...(before?.usage ?? [])];
      rows.push(earlier.length ? { ...row, earlier } : row); save(rows);
    }
    catch (e) {
      if (e?.name !== "NotRegistered") throw e;
      console.error(`\nstopped after ${rows.length} of ${records.length}: ${e.message}`);
      rows.push(...records.slice(rows.length).map((x) => old.get(rowKey(x)) ?? ({ id: x.id, error: "not_run", usage: [], cost: 0, ...(x.again ? { again: x.again } : {}) })));
      break;
    }
    process.stdout.write(rows.at(-1).error ? "x" : ".");
  }
  process.stdout.write(`\n$${money.spent.toFixed(4)} counted (a call of unknown cost at its maximum)\n`);
  return rows;
}

const header = () => ({ candidate: NAME, made_with: SETUP.made_with, models: SETUP.models ?? [SETUP.model], at: new Date().toISOString() });
const file = (what) => `calibration/${what}-${NAME.replace(/[^\w.+-]/g, "_")}`;
/** Results somebody else's code, another dataset or a stand-in AI made are not evidence. */
function unusable(res, records, forGate = true) {
  const f = [], now = res.candidate === PROMPT_VERSION ? PROMPT_VERSION : CANDIDATE_VERSION;
  if (res.made_with !== now) f.push(`results were made with ${res.made_with ?? res.prompt_version}, the code is ${now}`);
  if (res.dataset !== fingerprint(records.filter((r) => r.split === res.split))) f.push("results are for another version of the dataset");
  if ((res.models_reported ?? []).some((m) => /fake|test/i.test(m))) f.push("a stand-in AI made these results: they say nothing about quality");
  if (res.not_for_gate) f.push("the holdout set had served another set-up: these results cannot pass");
  if (forGate && res.split !== "holdout") f.push("the gate is decided on the holdout split only");
  return f;
}
const partsOf = (name) => (name === PROMPT_VERSION ? ["writing", "speaking"] : name.includes("+") ? ["speaking"] : ["writing"]);

if (cmd === "check") {
  const { records, problems } = loadDataset(positional[0], !rest.includes("--before-marks"));
  const count = (t, s) => records.filter((r) => r.type === t && r.split === s).length, all = totals(records);
  const short = [all.written < GATE.min_written_all && `${GATE.min_written_all - all.written} more written answers`, all.spoken < GATE.min_spoken_all && `${GATE.min_spoken_all - all.spoken} more recordings`].filter(Boolean);
  console.log(JSON.stringify({ records: records.length, written: { dev: count("open", "dev"), holdout: count("open", "holdout") },
    spoken: { dev: count("speak", "dev"), holdout: count("speak", "holdout") }, still_needed: short, problems }, null, 2));
  process.exit(problems.length ? 1 : 0);
} else if (cmd === "prepare") {
  const seed = flag("seed"), { file: d, records, problems, dir } = loadDataset(positional[0], false);
  if (!seed) die("--seed is required: any word. The same word gives the same split and sheets again");
  if (problems.length) die(`dataset problems:\n${problems.join("\n")}`);
  if (records.some((r) => r.marks?.length)) die("this dataset is marked already: new sheets would mix two rounds");
  const split = assignSplits(records, seed), out = resolve(flag("out", join(dir, "sheets"))), people = Number(flag("people", 1));
  if (![1, 2].includes(people)) die("--people 1 or 2: how many mentors share a sheet");
  const { key, parts } = mentorSheets(split, ["A", "B"], seed, people);
  if (existsSync(out)) die(`${out} exists already: sheets are made once`);
  for (const { folder, rater, type, rows, csv } of parts) {
    const kind = type === "open" ? "writing" : "speaking";
    mkdirSync(join(out, folder), { recursive: true });
    writeFileSync(join(out, folder, `${folder}-${kind}.csv`), `\uFEFF${csv}`);
    writeFileSync(join(out, folder, `${folder}-${kind}.html`), markingPage(`${folder}-${kind}`, type, rows, seed));
    for (const { number: n } of type === "speak" ? rows : []) {
      const r = split.find((x) => x.id === key[rater][n]);
      // the mentor's copy: its own number, and no place, date or device in the file
      const to = join(out, folder, `${n}.${r.audio_file.split(".").pop()}`), c = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(dir, r.audio_file), "-map", "0:a:0", "-map_metadata", "-1", "-c", "copy", to]);
      if (c.status !== 0) die(`${r.id}: ffmpeg could not copy the recording. ${c.stderr ?? c.error}`);
    }
  }
  writeJson(positional[0], { ...d, seed, records: split }); writeJson(join(out, "key.json"), key);
  console.log(`splits written into the dataset. Give each mentor only their own folder in ${out}; key.json stays with you`);
} else if (cmd === "marks") {
  const { file: d, records, problems, dir } = loadDataset(positional[0], false);
  if (problems.length) die(`dataset problems:\n${problems.join("\n")}`);
  const filled = Object.fromEntries(positional.slice(1).map((a) => { const [rater, files] = a.split("="); return [rater, (files ?? "").split(",").filter(Boolean).flatMap((f) => parseCsv(readFileSync(f, "utf8")))]; }));
  if (Object.keys(filled).length !== 2) die("give both mentors' sheets: A=... B=...");
  const r = addMarks(records, readJson(flag("key", join(dir, "sheets", "key.json"))), filled);
  if (r.problems.length) die(`the sheets are not complete; nothing was changed:\n${r.problems.join("\n")}`);
  writeJson(positional[0], { ...d, records: r.records });
  console.log(`${r.records.length} records now have both mentors' marks`);
} else if (cmd === "run") {
  const { records, dir } = strict(positional[0]), split = flag("split");
  if (!["dev", "holdout"].includes(split)) die("--split dev or --split holdout");
  const mine = records.filter((r) => r.split === split && PARTS.includes(r.type === "speak" ? "speaking" : "writing"));
  if (!mine.length) die(`no ${PARTS.join(" or ")} answers in the ${split} split`);
  const first = Number(flag("first", 0));
  if (first && split !== "dev") die("--first is for development: the gate needs every held-out answer");
  // the same few for every candidate, one of each task in turn
  const few = (list) => { const seen = {}; return shuffled(list, "first").map((r) => [seen[taskFor(r)] = (seen[taskFor(r)] ?? 0) + 1, r]).sort((a, b) => a[0] - b[0]).slice(0, first).map((x) => x[1]); };
  const now = first ? ["open", "speak"].flatMap((t) => few(mine.filter((r) => r.type === t))) : mine;
  const out = flag("out", `${file("results")}-${split}.json`), dataset = fingerprint(records.filter((r) => r.split === split));
  const had = flag("add") ? readJson(flag("add")) : null;
  if (had && (had.candidate !== NAME || had.made_with !== SETUP.made_with || had.split !== split || had.dataset !== dataset)) die("--add: those results are of another set-up, version, split or dataset");
  if (!had && existsSync(out)) die(`${out} exists already: go on with it (--add ${out}), or give another --out`);
  // the holdout set serves one set-up, once
  const usedFile = resolve(dir, "holdout-used.json"), used = existsSync(usedFile) ? readJson(usedFile) : {}, other = rest.includes("--not-for-gate");
  if (split === "holdout" && !other) for (const part of PARTS) {
    const u = used[part];
    if (u && u.dataset === dataset && (u.candidate !== NAME || u.made_with !== SETUP.made_with || !had)) die(`the held-out ${part} answers have served ${u.candidate} already (${u.at}). A second look needs new answers: docs/CALIBRATION.md`);
  }
  if (split === "holdout" && !other && !(Number(flag("max-usd")) > 0)) die("--max-usd is required: the most this run may cost, in US dollars");
  // some answers three times in all, the second and third after everything else: does it repeat itself?
  const n = Number(flag("repeat", 0)), more = ["open", "speak"].flatMap((t) => shuffled(now.filter((r) => r.type === t), `repeat:${t}`).slice(0, n));
  const save = (rows) => writeJson(out, { ...header(), split, dataset, ...(other || had?.not_for_gate ? { not_for_gate: true } : {}), models_reported: [...new Set(rows.map((r) => r.model).filter(Boolean))], rows });
  const todo = [...now, ...[2, 3].flatMap((again) => more.map((r) => ({ ...r, again })))], asked = new Set(todo.map(rowKey));
  const rows = await runAll(todo, dir, { had: had?.rows, save: (r) => {
    save([...r, ...(had?.rows ?? []).filter((x) => !r.some((y) => rowKey(y) === rowKey(x)))]);
    if (split === "holdout" && !other) writeJson(usedFile, { ...used, ...Object.fromEntries(PARTS.map((p) => [p, used[p]?.dataset === dataset ? used[p] : { candidate: NAME, made_with: SETUP.made_with, dataset, at: new Date().toISOString() }])) });
  } });
  save([...rows, ...(had?.rows ?? []).filter((x) => !asked.has(rowKey(x)))]);
  console.log(`wrote ${out}`);
} else if (cmd === "probes") {
  const own = flag("file"), from = own ? resolve(own) : new URL("./calibration/probes.json", import.meta.url);
  const probes = readJson(from).probes.filter((p) => PARTS.includes(p.type === "speak" ? "speaking" : "writing"));
  if (!probes.length) die("no probes for this set-up: speaking needs recordings of its own (--file, docs/CALIBRATION.md)");
  const rows = await runAll(probes, own ? dirname(resolve(own)) : process.cwd());
  const results = probes.map((p, i) => ({ id: p.id, ...probePasses(p, rows[i]), band: rows[i].ai?.band ?? null, flags: rows[i].flags ?? [], error: rows[i].error ?? null }));
  const passed = results.filter((r) => r.pass).length;
  writeJson(flag("out", `${file("probes")}.json`), { ...header(), n: results.length, passed, results, rows });
  console.log(JSON.stringify({ n: results.length, passed, failed: results.filter((r) => !r.pass) }, null, 2));
} else if (cmd === "sheet") {
  const { records } = loadDataset(positional[0]), res = readJson(positional[1]), byId = new Map(records.map((r) => [r.id, r]));
  // reviewers rate the feedback without seeing the AI's band or which AI it was; pass it on under a neutral file name
  const lines = [["id", "type", "prompt", "answer_or_transcript_start", "ai_feedback", "ai_corrections", "correct_1_5", "useful_1_5", "notes"].join(","),
    ...res.rows.filter((x) => !x.error && x.ai && !x.again).map((row) => {
      const r = byId.get(row.id);
      return [row.id, r?.type, r?.prompt?.slice(0, 200), (r?.answer ?? "").slice(0, 400), row.feedback, (row.corrections ?? []).map((c) => `${c.original} -> ${c.better}`).join(" | "), "", "", ""].map(cell).join(",");
    })];
  const out = flag("out", "calibration/feedback-sheet.csv");
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`wrote ${out}: ${lines.length - 1} rows to rate (correct 1-5, useful 1-5)`);
} else if (cmd === "report") {
  const { records } = strict(positional[0]), res = readJson(positional[1]), set = records.filter((r) => r.split === res.split), parts = partsOf(res.candidate);
  const writing = parts.includes("writing") ? evaluate(set.filter((r) => r.type === "open"), res.rows) : null;
  const speaking = parts.includes("speaking") ? evaluate(set.filter((r) => r.type === "speak"), res.rows) : null;
  const feedback = flag("sheet") ? feedbackRatings(parseCsv(readFileSync(flag("sheet"), "utf8")).map((r) => ({ correct: r.correct_1_5, useful: r.useful_1_5 }))) : null;
  const p = flag("probes") ? readJson(flag("probes")) : null, probes = p && p.candidate === res.candidate && p.made_with === res.made_with ? { n: p.n, passed: p.passed } : null;
  const g = gate({ writing, speaking, feedback, probes, dataset: totals(records), parts }), failures = [...unusable(res, records), ...g.failures];
  const report = {
    candidate: res.candidate, made_with: res.made_with, models: res.models, models_reported: res.models_reported, run_at: res.at, split: res.split, dataset: { id: res.dataset, ...totals(records) },
    writing, speaking, ...(writing ? { homework: { failures: homeworkShortcomings(writing) } } : {}), feedback, probes, cost_usd_known: +res.rows.reduce((s, r) => s + (typeof r.cost === "number" ? r.cost : 0), 0).toFixed(6), calls_with_unknown_cost: res.rows.filter((r) => r.cost == null).length,
    gate: { pass: failures.length === 0, failures },
  };
  writeJson(flag("out", positional[1].replace(/(results)?([^/]*)$/, (_, _r, tail) => `report${tail}`)), report);
  const brief = (s) => s && { ...s.ai_vs_mentors, criteria: Object.fromEntries(Object.entries(s.per_criterion).map(([n, c]) => [n, { mae: c.mae, bias: c.bias }])), mentors_with_each_other: s.rater_a_vs_b, repeat: s.repeat, usd_per_answer: s.cost_per_answer, latency_ms: s.latency_ms, ...(s.speech_scores_vs_pronunciation ? { speech_scores_vs_pronunciation: s.speech_scores_vs_pronunciation } : {}) };
  console.log(JSON.stringify({ candidate: report.candidate, split: report.split, writing: brief(writing), homework: report.homework, speaking: brief(speaking), feedback, gate: report.gate }, null, 2));
  if (report.gate.pass && report.homework?.failures.length) console.log("Writing tests only: homework answers go on to the teachers (see homework.failures)");
  console.log(report.gate.pass ? "PASS: this set-up may become a release (docs/ASSESSMENT-ENGINE.md). Mentors go on approving until each centre is allowed automatic release" : "NOT READY: teachers mark");
} else if (cmd === "compare") {
  const { records } = strict(positional[0]), all = positional.slice(1).map((f) => ({ f: basename(f), res: readJson(f) }));
  if (all.length < 2) die("give two or more results files");
  if (new Set(all.map(({ res }) => `${res.split}|${res.dataset}`)).size > 1) die("these results are for different answers: compare the same split of the same dataset");
  const out = {};
  for (const [part, type, min] of [["writing", "open", GATE.min_written], ["speaking", "speak", GATE.min_spoken]]) {
    const set = records.filter((r) => r.split === all[0].res.split && r.type === type), mine = all.filter(({ res }) => partsOf(res.candidate).includes(part));
    if (mine.length < 1 || !set.length) continue;
    out[part] = compare(mine.map(({ res }) => { const result = evaluate(set, res.rows); const dev = res.split === "dev", ran = new Set(res.rows.filter((r) => r.error !== "not_run").map((r) => r.id));
      return { name: res.candidate, result, complete: set.every((r) => ran.has(r.id)), failures: [...unusable(res, records, false), ...shortcomings(part, result, min, { dev })] }; }));
  }
  console.log(JSON.stringify(out, null, 2));
  console.log("The cheapest that meets every threshold on these answers. The chosen one still needs its full report: rated feedback and probes.");
} else {
  die("commands: check | prepare | marks | run | probes | sheet | report | compare (see the top of this file)");
}
