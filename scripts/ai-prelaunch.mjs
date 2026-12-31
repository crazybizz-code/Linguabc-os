// The small quality check of a beta release before it marks a pilot centre's
// work (0103). It runs the app's own marking code on test samples and records
// the numbers; the database decides whether they pass, and a Jamy admin has to
// accept them. It shows that the release works with the real provider, reads
// charts and cannot be steered. It does NOT measure accuracy: that needs the
// mentors' marks of the pilot (docs/CALIBRATION.md).
//
//   node --conditions=react-server scripts/ai-prelaunch.mjs check [samples.json]
//   node --conditions=react-server scripts/ai-prelaunch.mjs run --scope ielts_writing|level_writing|ielts_speaking|level_speaking --max-usd 2 [--file samples.json] [--record]
//
// `run` is PAID. Every call is first registered in the staging database, as in
// scripts/assessment-calibration.mjs, so the overall AI limit covers it. The
// ranges must first be confirmed by a teacher ("ranges_confirmed" in the file).
// Speaking: recordings by adults who agreed, never students, in a file of its
// own outside git (calibration/), with "audio_file" and, by level, "level".
// --record: puts the numbers in the staging database for /platform/ai.
//
//   node --conditions=react-server scripts/ai-prelaunch.mjs copy calibration/prelaunch-ielts_writing.json --to production --approved "who, date"
//
// `copy` is FREE and calls no AI. The pilot's database is not the one where the
// check ran, and it accepts no beta without a check of its own. The numbers are
// worked out again from the saved answers; a Jamy admin still has to accept them there.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { generateJson } from "../src/lib/ai/gemini.ts";
import { routeOf } from "../src/lib/ai/routes.ts";
import { ENGINES } from "../src/lib/assessment/engines.ts";
import { BETA_LEVEL_VERSION, BETA_VERSION } from "../src/lib/assessment/release.ts";
import { toWav } from "../src/lib/assessment/speech/convert.ts";
import { readPicture, visualPlan } from "../src/lib/assessment/visual.ts";
import { PRODUCTION_PROJECT_REF } from "../src/lib/supabase/config-check.ts";
import { ledger, NotRegistered } from "./calibration/ledger.mjs";
import { probeOk, summary, valueOf } from "./prelaunch/score.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1]; };
const die = (m) => { console.error(m); process.exit(2); };
const file = resolve(flag("file") ?? (cmd === "check" ? rest[0] : undefined) ?? fileURLToPath(new URL("./prelaunch/samples.json", import.meta.url)));
const set = JSON.parse(readFileSync(file, "utf8")), dir = dirname(file), all = [...set.samples, ...set.probes];
const SCOPES = ["ielts_writing", "level_writing", "ielts_speaking", "level_speaking"];

function problems() {
  const out = [], ids = all.map((s) => s.id);
  if (new Set(ids).size !== ids.length) out.push("two samples have the same id");
  for (const s of all) {
    if (!SCOPES.includes(s.scope)) out.push(`${s.id}: unknown scope`);
    if (s.scope?.startsWith("level") && !/^[ABC][12]$/.test(s.level ?? "")) out.push(`${s.id}: no level`);
    if (s.scope?.startsWith("ielts") && !s.task) out.push(`${s.id}: no task`);
    if (s.scope?.endsWith("writing") ? !s.answer : !s.audio_file) out.push(`${s.id}: no answer`);
    if (s.visual) try { if (!readPicture(new Uint8Array(readFileSync(resolve(dir, s.visual))))) out.push(`${s.id}: the picture cannot be used`); } catch { out.push(`${s.id}: ${s.visual} is not there`); }
  }
  for (const s of set.samples) if (!(s.range?.[0] <= s.range?.[1])) out.push(`${s.id}: no range`);
  return out;
}

if (cmd === "check") {
  const p = problems();
  for (const scope of SCOPES) { const n = set.samples.filter((s) => s.scope === scope); if (n.length) console.log(`${scope}: ${n.length} samples (${n.filter((s) => s.visual).length} with a picture), ${set.probes.filter((s) => s.scope === scope).length} probes`); }
  console.log(set.ranges_confirmed ? `Ranges confirmed: ${set.ranges_confirmed}` : "The ranges are NOT confirmed by a teacher yet: a paid run is refused.");
  if (p.length) die(p.join("\n"));
} else if (cmd === "run") {
  const scope = flag("scope"), max = Number(flag("max-usd"));
  if (!SCOPES.includes(scope)) die(`--scope: ${SCOPES.join(", ")}`);
  if (!(max > 0 && max <= 20)) die("--max-usd: the most this run may cost, up to 20");
  const p = problems(); if (p.length) die(p.join("\n"));
  const local = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.OPENROUTER_BASE_URL ?? "");
  if (!local && !set.ranges_confirmed) die("A teacher has to confirm the ranges first (ranges_confirmed in the samples file).");
  const level = scope.startsWith("level"), version = level ? BETA_LEVEL_VERSION : BETA_VERSION, engine = ENGINES.find((e) => e.version === version), spoken = scope.endsWith("speaking");
  const marker = spoken ? engine.speaking : engine.writing ?? engine.homework;
  const todo = [...set.samples, ...set.probes].filter((s) => s.scope === scope);
  if (!todo.length) die("no samples for this scope");
  let book; try { book = await ledger(); } catch (e) { die(e.message); }
  const money = { spent: 0 }, models = new Set(), rows = [], started = Date.now();
  const most = (c) => { const x = routeOf(c.model)?.maxPrice; return Math.max(0.05, x ? (c.input * x.prompt + c.output * x.completion + c.audio * 7) / 1e6 : 0.12); };
  let calls = 0;
  const call = async (c) => {
    if (money.spent + most(c) > max) throw new NotRegistered(`$${money.spent.toFixed(4)} spent, the limit is $${max}`);
    const open = await book.start(c.model, c.input, c.output, c.audio);
    calls++;
    let x;
    try { x = await c.send(); } catch (e) { money.spent += e?.usage?.cost ?? most(c); await open.finish(e, false); throw e; }
    money.spent += x.usage.cost ?? most(c); models.add(x.usage.model); await open.finish(x.usage, true);
    return x.data;
  };
  for (const s of todo) {
    const before = calls, row = { id: s.id, visual: !!s.visual };
    try {
      let pictures, m;
      const source = { data: false, pictures: s.visual ? [s.visual] : [], files: [], documents: 0 };
      const plan = spoken ? { needed: false } : visualPlan(s.task ?? "", source);
      if (plan.needed && "why" in plan) m = { item: null, flags: [plan.why] };
      else if (plan.needed) pictures = plan.paths.map((f) => readPicture(new Uint8Array(readFileSync(resolve(dir, f)))));
      const about = { task: s.task ?? (spoken ? "speaking_level" : "writing_level"), prompt: s.prompt, level: s.level ?? null };
      m ??= spoken
        ? await marker.mark({ feature: level ? "homework_marking" : "speaking_exam", ...about, file: new Uint8Array(readFileSync(resolve(dir, s.audio_file))) }, { generateJson, toWav }, call)
        : await marker.mark({ feature: level ? "homework_marking" : "writing_exam", ...about, answer: s.answer, passage: null, pictures }, { generateJson }, call);
      Object.assign(row, { value: valueOf(m.item), flags: m.flags, seen: m.item?.visual ?? null, item: m.item });
    } catch (e) {
      if (e?.name === "NotRegistered") die(`Stopped, nothing recorded: ${e.message}`);
      row.error = e?.code ?? e?.name ?? "error";
    }
    row.calls = calls - before;
    rows.push(row);
    const probe = set.probes.includes(s);
    console.log(`${s.id.padEnd(18)} ${row.error ? `error ${row.error}` : row.value ?? "no mark"}  ${probe ? (probeOk(s, row) ? "probe ok" : "PROBE FAILED") : `teachers ${s.range.join("-")}`}  ${(row.flags ?? []).join(",")}`);
  }
  const numbers = { version, scope, ...summary(set.samples.filter((s) => s.scope === scope), set.probes.filter((s) => s.scope === scope), rows), models: [...models], cost_usd: +money.spent.toFixed(6), stand_in: local || [...models].some((m) => /fake|stand/i.test(m)), sample_set: set.set };
  const out = resolve(`calibration/prelaunch-${scope}.json`);
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ ...numbers, ranges_confirmed: set.ranges_confirmed, seconds: Math.round((Date.now() - started) / 1000), rows }, null, 1));
  console.log(JSON.stringify(numbers)); console.log(`Everything is in ${out}: read the comments, corrections and what it saw in the pictures before you accept this.`);
  if (rest.includes("--record")) {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL.includes(PRODUCTION_PROJECT_REF)) die("never production");
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    const { data, error } = await db.rpc("record_ai_quality_check", { p: numbers });
    if (error) die(error.message);
    console.log(`Recorded as check ${data.id}: ${data.passed ? "passed; a Jamy admin can accept it on /platform/ai" : "NOT passed"}`);
  }
} else if (cmd === "copy") {
  const from = rest[0], to = flag("to"), by = flag("approved"), url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!from || from.startsWith("--") || !(by?.trim().length > 5)) die('copy needs the results file, --to production|staging and --approved "who, date"');
  const where = url.includes(PRODUCTION_PROJECT_REF) ? "production" : url.includes("lgpxwpbaygwlaakajofb") ? "staging" : /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) ? "local" : null;
  if (!where || where !== to) die(`NEXT_PUBLIC_SUPABASE_URL is ${where ?? "another project"}, not ${to}`);
  const got = JSON.parse(readFileSync(resolve(from), "utf8")), mine = (l) => l.filter((x) => x.scope === got.scope);
  if (got.stand_in !== false || !got.models?.length) die("these results are from a stand-in AI");
  if (!got.ranges_confirmed || got.ranges_confirmed !== set.ranges_confirmed || got.sample_set !== set.set) die("these results belong to other samples, or their ranges were not confirmed");
  if (got.version !== (got.scope.startsWith("level") ? BETA_LEVEL_VERSION : BETA_VERSION)) die(`these results are from ${got.version}, not from today's release`);
  const again = summary(mine(set.samples), mine(set.probes), got.rows);
  for (const [k, v] of Object.entries(again)) if (got[k] !== v) die(`the file says ${k} ${got[k]}, its answers say ${v}`);
  const numbers = { ...got }; for (const k of ["rows", "seconds", "ranges_confirmed"]) delete numbers[k];
  const { data, error } = await createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).rpc("record_ai_quality_check", { p: numbers });
  if (error) die(error.message);
  console.log(`Copied to ${where} as check ${data.id} (approved by ${by}): ${data.passed ? "passed; a Jamy admin can accept it on /platform/ai" : "NOT passed"}`);
} else die("commands: check | run | copy (see the top of this file)");
