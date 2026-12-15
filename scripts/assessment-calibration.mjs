// Calibration: how close are the AI's bands to mentors' bands on the same
// work? Run before any centre is allowed auto-release, and again after any
// change of model or prompt. Passing unit and mock tests says nothing about
// this; only real, mentor-marked work does.
//
//   OPENROUTER_API_KEY=... node --conditions=react-server scripts/assessment-calibration.mjs refs.json [report.json]
//
// refs.json: an array of anonymised reference answers, each marked by a
// mentor (ideally two, agreeing):
//   { "id": "w-001", "type": "open", "prompt": "...", "answer": "...", "level": "B2",
//     "mentor_band": 6.5, "mentor_criteria": { "Task Response": 6, ... } }
//   { "id": "s-001", "type": "speak", "prompt": "...", "audio_file": "s-001.webm", "mentor_band": 6 }
// Remove names and anything that identifies a student before using real
// work: the answers are sent to the AI provider. Never commit refs.json.
//
// Gate (all must hold): at least 30 written and 30 spoken references, mean
// absolute error <= 0.5 band, >= 80% within half a band, no AI band 1.5 or
// more above the mentor's, and every flagged reference is one a mentor
// would also want to see.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { generateJson } from "../src/lib/ai/gemini.ts";
import { PROMPT_VERSION, SPEAKING_SCHEMA, WRITING_SCHEMA, injectionSuspected, newNonce, speakingPrompt, writingPrompt } from "../src/lib/assessment/prompt.ts";
import { checkItem } from "../src/lib/assessment/validate.ts";

const [refsPath, outPath = "calibration-report.json"] = process.argv.slice(2);
if (!refsPath) { console.error("usage: node --conditions=react-server scripts/assessment-calibration.mjs refs.json [report.json]"); process.exit(2); }
const refs = JSON.parse(readFileSync(refsPath, "utf8"));
const MIME = { m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", webm: "audio/webm", mp3: "audio/mpeg", wav: "audio/wav" };

const rows = [];
let cost = 0, unknownCost = 0;
for (const ref of refs) {
  const nonce = newNonce();
  const flags = new Set();
  let parts, p;
  if (ref.type === "speak") {
    const file = resolve(dirname(refsPath), ref.audio_file);
    p = speakingPrompt({ prompt: ref.prompt, level: ref.level }, nonce);
    parts = [{ text: p.user }, { inlineData: { mimeType: MIME[file.split(".").pop()] ?? "audio/webm", data: readFileSync(file).toString("base64") } }];
  } else {
    if (injectionSuspected(ref.answer)) flags.add("suspected_injection");
    p = writingPrompt({ prompt: ref.prompt, answer: ref.answer, level: ref.level }, nonce);
    parts = [{ text: p.user }];
  }
  try {
    const { data, usage } = await generateJson(parts, ref.type === "speak" ? SPEAKING_SCHEMA : WRITING_SCHEMA,
      { system: p.system, temperature: 0.1, maxOutput: ref.type === "speak" ? 3500 : 2000, reasoningBudget: 1024 });
    if (usage.cost == null) unknownCost++; else cost += usage.cost;
    const c = checkItem(ref.type, data, { prompt: ref.prompt, answer: ref.type === "speak" ? null : ref.answer });
    if ("error" in c) { rows.push({ id: ref.id, type: ref.type, error: c.error }); continue; }
    c.flags.forEach((f) => flags.add(f));
    const criteria = Object.fromEntries(c.item.criteria.map((x) => [x.name, x.band]));
    rows.push({ id: ref.id, type: ref.type, mentor: ref.mentor_band, ai: c.item.band, diff: c.item.band - ref.mentor_band,
      flags: [...flags], criteria, mentor_criteria: ref.mentor_criteria ?? null });
  } catch (e) {
    rows.push({ id: ref.id, type: ref.type, error: e?.code ?? "error" });
  }
  process.stdout.write(".");
}
process.stdout.write("\n");

function stats(list) {
  const ok = list.filter((r) => r.diff != null);
  const abs = ok.map((r) => Math.abs(r.diff));
  const n = ok.length;
  return {
    n, errors: list.length - n,
    mae: n ? +(abs.reduce((a, b) => a + b, 0) / n).toFixed(3) : null,
    bias: n ? +(ok.reduce((a, r) => a + r.diff, 0) / n).toFixed(3) : null,
    within_half: n ? +(abs.filter((d) => d <= 0.5).length / n).toFixed(3) : null,
    exact: n ? +(abs.filter((d) => d === 0).length / n).toFixed(3) : null,
    over_by_1_5: ok.filter((r) => r.diff >= 1.5).map((r) => r.id),
    flagged: ok.filter((r) => r.flags.length).length,
  };
}
const writing = stats(rows.filter((r) => r.type !== "speak"));
const speaking = stats(rows.filter((r) => r.type === "speak"));
const gate = (s) => s.n >= 30 && s.mae <= 0.5 && s.within_half >= 0.8 && s.over_by_1_5.length === 0;
const report = {
  prompt_version: PROMPT_VERSION, model: process.env.OPENROUTER_MODEL || process.env.GEMINI_MODEL || "(default)", at: new Date().toISOString(),
  writing: { ...writing, passes: gate(writing) }, speaking: { ...speaking, passes: gate(speaking) },
  cost_usd: +cost.toFixed(4), calls_with_unknown_cost: unknownCost, rows,
};
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ writing: report.writing, speaking: report.speaking, cost_usd: report.cost_usd, calls_with_unknown_cost: unknownCost }, null, 2));
console.log(report.writing.passes && report.speaking.passes ? "PASS: auto-release may be considered" : "NOT READY: keep mentor approval");
