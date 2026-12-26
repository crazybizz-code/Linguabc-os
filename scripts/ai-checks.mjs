// The first paid checks of everything that is NOT marking: drafts, worksheets,
// follow-up questions. The app's own code, on STAGING's keys, and every call
// is first registered in the staging database, like calibration
// (./calibration/ledger.mjs). Costs money: needs its own go-ahead.
//
//   node --conditions=react-server scripts/ai-checks.mjs drafts    --n 10 --max-usd 0.6
//   node --conditions=react-server scripts/ai-checks.mjs worksheets --dir calibration/worksheets --max-usd 1
//   node --conditions=react-server scripts/ai-checks.mjs followups --dir calibration/staff --model mimo|voxtral|muse --max-usd 1
//
// worksheets: PDF, JPG, PNG, TXT. Teachers' material only, no student's work.
// followups: recordings of ADULT STAFF only; each file name says the question
// it answers: "Do you like cooking.webm". Writes calibration/checks-*.json with the
// answers for people to rate, and tokens, reasoning, seconds, tries, time and cost
// of every call for scripts/ai-budget.mjs --measured.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// the app writes imports without ".ts" and with "@/"
registerHooks({ resolve(spec, ctx, next) {
  const base = spec.startsWith("@/") ? fileURLToPath(new URL(`../src/${spec.slice(2)}`, import.meta.url))
    : spec.startsWith(".") && ctx.parentURL?.includes("/src/") ? fileURLToPath(new URL(spec, ctx.parentURL)) : null;
  return base && !existsSync(base) && existsSync(`${base}.ts`) ? next(pathToFileURL(`${base}.ts`).href, ctx) : next(spec, ctx);
} });
const { extractDraft, extractLimit, generateDraft, generateLimit } = await import("../src/lib/ai/assignment-draft.ts");
const { generateJson } = await import("../src/lib/ai/gemini.ts");
const { routeOf } = await import("../src/lib/ai/routes.ts");
const { audioPart, openRecording, textTokens, TOKENS_PER_SECOND } = await import("../src/lib/assessment/providers.ts");
const { toWav } = await import("../src/lib/assessment/speech/convert.ts");
const { checkFollowup, followupPrompt, FOLLOWUP_OUTPUT, FOLLOWUP_REASONING, FOLLOWUP_SCHEMA } = await import("../src/lib/speaking-exam/followup.ts");
const { ledger } = await import("./calibration/ledger.mjs");

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n, d) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : d; };
const die = (m) => { console.error(m); process.exit(2); };
const max = Number(flag("max-usd"));
if (!["drafts", "worksheets", "followups"].includes(cmd)) die("drafts | worksheets | followups (see the top of this file)");
if (!(max > 0)) die("--max-usd is required: the most this run may cost, in US dollars");
const files = (types) => { const d = flag("dir"); if (!d || !existsSync(d)) die("--dir: the folder with the files"); return readdirSync(d).filter((f) => types.includes(extname(f).toLowerCase())).sort().map((f) => join(d, f)); };

const jobs = [];
if (cmd === "drafts") {
  const kinds = [["reading", 10], ["grammar", 10], ["vocabulary", 10], ["listening", 8], ["writing", 3]], levels = ["A2", "B1", "B2"], topics = ["Travel", "Health", "Technology", "Food", "Work"];
  for (let i = 0; i < Number(flag("n", 10)); i++) {
    const [skill, count] = kinds[i % kinds.length], ask = { skill, count, level: levels[i % 3], topic: topics[(i + 2) % 5], focus: "" };
    jobs.push({ name: `${skill} ${ask.level} ${ask.topic}`, work: "draft", limit: generateLimit(ask), run: () => generateDraft(ask).then((r) => ({ usage: r.usage, result: r.draft })) });
  }
} else if (cmd === "worksheets") {
  const mime = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };
  for (const f of files([".pdf", ".jpg", ".jpeg", ".png", ".txt"])) {
    const bytes = readFileSync(f), type = mime[extname(f).toLowerCase()], part = type ? { inlineData: { mimeType: type, data: bytes.toString("base64") } } : { text: `WORKSHEET (plain text):\n\n${bytes.toString("utf8").slice(0, 60000)}` };
    jobs.push({ name: f, work: "extract", limit: extractLimit(part), run: () => extractDraft({ file: part, skill: "reading", level: "B1" }).then((r) => ({ usage: r.usage, result: r.draft })) });
  }
} else {
  const model = { mimo: "xiaomi/mimo-v2.6-pro", voxtral: "mistralai/voxtral-small-24b-2507", muse: "meta/muse-spark-open" }[flag("model")];
  if (!model) die("--model mimo, voxtral or muse");
  for (const f of files([".webm", ".ogg", ".m4a", ".mp4", ".wav"])) {
    let rec = openRecording(new Uint8Array(readFileSync(f)));
    if ("why" in rec) { console.error(`${f}: ${rec.why}, left out`); continue; }
    if (!routeOf(model).audio.includes(rec.mime)) { const wav = await toWav(rec.bytes); if (!wav) { console.error(`${f}: could not be converted, left out`); continue; } rec = { bytes: wav, mime: "audio/wav", seconds: rec.seconds }; }
    const after = f.split(/[\\/]/).pop().replace(/\.\w+$/, ""), p = followupPrompt({ after, asked: [after], level: "B2" }), audio = Math.ceil(rec.seconds * TOKENS_PER_SECOND);
    jobs.push({ name: f, work: "followup", seconds: rec.seconds, limit: { model, input: textTokens(p.system, p.user, FOLLOWUP_SCHEMA) + audio, output: FOLLOWUP_OUTPUT + FOLLOWUP_REASONING, audio },
      run: () => generateJson([{ text: p.user }, audioPart(rec)], FOLLOWUP_SCHEMA, { feature: "speaking_exam", model, system: p.system, temperature: 0.6, maxOutput: FOLLOWUP_OUTPUT, reasoningBudget: FOLLOWUP_REASONING })
        .then((r) => ({ usage: r.usage, result: { said: r.data?.question ?? null, asked: checkFollowup(r.data, [after]) } })) });
  }
}
if (!jobs.length) die("nothing to do");

const book = await ledger().catch((e) => die(e.message));
const out = flag("out", `calibration/checks-${cmd}${flag("model") ? `-${flag("model")}` : ""}.json`), rows = [];
if (existsSync(out)) die(`${out} exists already: give another --out`);
const most = (l) => { const p = routeOf(l.model)?.maxPrice ?? { prompt: 2, completion: 7 }; return Math.max(0.05, (l.input * p.prompt + l.output * p.completion + (l.audio ?? 0) * 7) / 1e6); };
let spent = 0;
for (const j of jobs) {
  if (spent + most(j.limit) > max) { console.error(`stopped: $${spent.toFixed(4)} counted, the limit is $${max}`); break; }
  let open; try { open = await book.start(j.limit.model, j.limit.input, j.limit.output, j.limit.audio ?? 0); } catch (e) { console.error(`stopped: ${e.message}`); break; }
  const began = performance.now(), row = { name: j.name, work: j.work };
  const note = (usage, more) => rows.push({ ...row, usage: [{ ...(usage ?? { model: j.limit.model, cost: null }), ...(j.seconds ? { seconds: j.seconds } : {}), ms: Math.round(performance.now() - began), ...more.call }], ...more.row });
  try { const r = await j.run(); note(r.usage, { row: { result: r.result } }); spent += r.usage.cost ?? most(j.limit); await open.finish(r.usage, true); }
  catch (e) {
    const free = !e?.usage && e?.chargeUnknown !== true && typeof e?.code === "string";
    note(e?.usage ?? (free ? { model: j.limit.model, cost: 0 } : null), { call: { failed: e?.code ?? "error" }, row: { error: e?.code ?? "error" } });
    spent += free ? 0 : e?.usage?.cost ?? most(j.limit); await open.finish(e, false);
  }
  mkdirSync("calibration", { recursive: true }); writeFileSync(out, JSON.stringify({ version: 1, checks: cmd, at: new Date().toISOString(), rows }, null, 2));
  process.stdout.write(rows.at(-1).error ? "x" : ".");
}
console.log(`\n${rows.length} of ${jobs.length} done, ${rows.filter((r) => r.error).length} failed; $${spent.toFixed(4)} counted (a call of unknown cost at its maximum)\nwrote ${out}`);
