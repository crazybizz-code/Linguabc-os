// Keys, models and privacy per AI feature (src/lib/ai/features.ts), against
// the real provider client and a local stand-in that records each request.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { ENGINES } from "../../src/lib/assessment/engines.ts";
import { RELEASE_MODEL, RELEASES } from "../../src/lib/assessment/release.ts";
import { answerZdr, zdrRows } from "./fixtures/zdr.mjs";
import { runAssessments } from "../../src/lib/assessment/engine.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true, format: "module" };
    if (spec === "@/lib/supabase/admin") return { url: `data:text/javascript,${encodeURIComponent("export const createAdminClient = () => ({ rpc: async (fn, a) => { if (fn === 'record_ai_bill') globalThis.__bill.push(a); return { error: null }; } });")}`, shortCircuit: true, format: "module" };
    let base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : null;
    if (!base && spec.startsWith(".") && ctx.parentURL?.includes("/src/")) base = fileURLToPath(new URL(spec, ctx.parentURL));
    if (base && !existsSync(base) && existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true, format: "module-typescript" };
    return next(spec, ctx);
  },
});
globalThis.__bill = [];
const { generateJson, aiReady } = await import("../../src/lib/ai/gemini.ts");
const { forgetZdrList } = await import("../../src/lib/ai/zdr.ts");
const { engine, oneModel } = await import("../../src/lib/assessment/engines.ts");
const PINNED = RELEASE_MODEL[ENGINES[0].version];
let zdr;   // the public list the stand-in gives
const F = await import("../../src/lib/ai/features.ts");
const { readOpenRouterBill } = await import("../../src/lib/ai/bill.ts");
const { speakScript } = await import("../../src/lib/ai/fish.ts");

let server, seen, reply;
const ALL = [...Object.values(F.AI_KEYS), "CENTRE_TTS_FISH_API_KEY", "LIBRARY_TTS_FISH_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY", "FISH_AUDIO_API_KEY",
  "OPENROUTER_MODEL", "GEMINI_MODEL", "AI_GENERATION_MODEL", "AI_EXTRACTION_MODEL", "AI_LIBRARY_MODEL", "AI_REQUIRE_FEATURE_KEYS", "AI_STUDENT_PRIVACY"];
const MARKING = ["speaking_exam", "writing_exam", "homework_marking"];
const FEATURES = Object.keys(F.AI_KEYS);
const ok = (_q, res) => res.end(JSON.stringify({ model: "m", choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } }));
before(async () => {
  server = createServer((req, res) => { if (zdr && answerZdr(req, res, zdr)) return; let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => {
    seen.push({ url: req.url, key: (req.headers.authorization ?? req.headers["x-goog-api-key"] ?? "").replace("Bearer ", ""), body: b ? JSON.parse(b) : null }); reply(req, res); }); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENROUTER_BASE_URL = process.env.GEMINI_BASE_URL = process.env.FISH_AUDIO_BASE_URL = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => { forgetZdrList(); zdr = zdrRows(); for (const k of ALL) delete process.env[k]; seen = []; reply = ok; globalThis.__bill.length = 0; });
const ask = (feature, over = {}) => generateJson([{ text: "x" }], {}, { feature, maxOutput: 10, ...(MARKING.includes(feature) ? { model: PINNED } : {}), ...over });

test("every feature pays with its own key", async () => {
  process.env.AI_STUDENT_PRIVACY = "confirmed"; process.env.OPENROUTER_API_KEY = "shared";
  for (const f of FEATURES) process.env[F.AI_KEYS[f]] = `key-${f}`;
  for (const f of FEATURES) await ask(f);
  assert.deepEqual(seen.map((s) => s.key), FEATURES.map((f) => `key-${f}`));
  Object.assign(process.env, { CENTRE_TTS_FISH_API_KEY: "tts-centre", LIBRARY_TTS_FISH_API_KEY: "tts-library", FISH_AUDIO_API_KEY: "shared" });
  seen = []; reply = (_q, res) => res.end(Buffer.alloc(4000, 1));
  await speakScript("Good morning to you.", {}, { who: "centre" }); await speakScript("Good morning to you.", {}, { who: "library" });
  assert.deepEqual(seen.map((s) => s.key), ["tts-centre", "tts-library"]);
});

test("a feature without its own key uses the shared one, or is off when own keys are required", async () => {
  Object.assign(process.env, { AI_STUDENT_PRIVACY: "confirmed", OPENROUTER_API_KEY: "shared", GEMINI_API_KEY: "g", FISH_AUDIO_API_KEY: "shared" });
  for (const f of FEATURES) await ask(f);
  assert.ok(seen.every((s) => s.key === "shared"));
  process.env.AI_REQUIRE_FEATURE_KEYS = "on"; process.env.AI_EXTRACTION_OPENROUTER_API_KEY = "own"; seen = [];
  for (const f of FEATURES) {
    assert.equal(F.aiConfigured(f), f === "extraction", f);
    if (f !== "extraction") await assert.rejects(ask(f), { code: "ai_unconfigured" });
  }
  assert.equal(F.fishKey("centre"), undefined); assert.equal(F.fishKey("library"), undefined);
  await assert.rejects(speakScript("Good morning to you.", {}, { who: "centre" }));
  assert.equal(seen.length, 0);
});

test("privacy: students' work and uploads only go where nothing is kept, whichever provider is the fallback", async () => {
  Object.assign(process.env, { AI_STUDENT_PRIVACY: "confirmed", OPENROUTER_API_KEY: "k" });
  for (const f of FEATURES) await ask(f);
  for (const [i, f] of FEATURES.entries()) {
    const p = seen[i].body.provider;
    assert.equal(p.data_collection, "deny", f); assert.equal(p.require_parameters, true);
    assert.equal(p.zdr, MARKING.includes(f) || f === "extraction" ? true : undefined, f);
    assert.equal(seen[i].body.models, undefined, "no second model to fall back to");
  }
});

test("privacy: nothing is sent when it cannot be guaranteed", async () => {
  // only a Gemini key: drafting may use it, students' work may not
  Object.assign(process.env, { AI_STUDENT_PRIVACY: "confirmed", GEMINI_API_KEY: "g" });
  for (const f of [...MARKING, "extraction"]) { assert.equal(F.aiConfigured(f), false, f); await assert.rejects(ask(f), { code: "ai_unconfigured" }); }
  assert.equal(seen.length, 0);
  reply = (_q, res) => res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }], usageMetadata: { promptTokenCount: 1 } }));
  await ask("homework_generation"); assert.match(seen[0].url, /gemini-3\.7-flash:generateContent/);
  // the account's own setting was not confirmed: marking waits, drafting works
  delete process.env.AI_STUDENT_PRIVACY; process.env.OPENROUTER_API_KEY = "k"; seen = []; reply = ok;
  for (const f of MARKING) await assert.rejects(ask(f), { code: "ai_unconfigured" });
  assert.equal(seen.length, 0);
  await ask("extraction"); assert.equal(seen.length, 1);
  // no provider meets the rules: refused, free, not sent again or elsewhere; marking is put on hold (ai_unconfigured)
  process.env.AI_STUDENT_PRIVACY = "confirmed"; process.env.GEMINI_API_KEY = "g"; seen = [];
  reply = (_q, res) => { res.statusCode = 404; res.end(JSON.stringify({ error: { message: "No endpoints found matching your data policy (Zero data retention)" } })); };
  await assert.rejects(ask("speaking_exam"), (e) => e.code === "ai_unconfigured" && e.chargeUnknown === false && !e.usage);
  assert.equal(seen.length, 1);
});

test("models: drafting reads the environment, marking never does", async () => {
  Object.assign(process.env, { AI_STUDENT_PRIVACY: "confirmed", OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "cheap/one", AI_EXTRACTION_MODEL: "openai/gpt-6.1-terra", AI_LIBRARY_MODEL: "library/one" });
  for (const f of FEATURES) await ask(f);
  assert.deepEqual(Object.fromEntries(FEATURES.map((f, i) => [f, seen[i].body.model])),
    { speaking_exam: PINNED, writing_exam: PINNED, homework_marking: PINNED, homework_generation: "cheap/one", extraction: "openai/gpt-6.1-terra", library_text: "library/one" });
  await assert.rejects(ask("writing_exam", { model: undefined }), { code: "ai_unconfigured" }, "no default for marking");
  // the releases: a pin is only ever added (a change here is a new release after calibration)
  assert.deepEqual(RELEASE_MODEL, { "assess-2026-12.2": "google/gemini-3.7-flash", "assess-2026-12.3": "google/gemini-3.7-flash", "assess-2027-01.1": "openai/gpt-6.1-terra", "assess-2027-01.2": "openai/gpt-6.1-terra" });
  for (const e of ENGINES) assert.equal(e.model, RELEASE_MODEL[e.version]);
  for (const v of Object.keys(RELEASE_MODEL)) assert.ok(RELEASES.some((r) => r.prompt === v));
  assert.doesNotMatch(readFileSync(join(ROOT, "src/lib/assessment/engine.ts"), "utf8") + readFileSync(join(ROOT, "src/lib/assessment/engines.ts"), "utf8"), /process\.env/);
});

test("marking: each release's jobs are claimed, reserved and marked with its own model and the exam's key", async () => {
  const jobs = [{ version: "old", exam: "speaking" }, { version: "new", exam: "writing" }, { version: "new" }], done = [], used = [], starts = [];
  const engines = ["old", "new"].map((version) => engine(version, `model/${version}`, oneModel(`model/${version}`, "1.1.0"), { prompt: version, rubrics: "1.1.0" }));
  let now;
  const rpc = async (fn, a) => {
    if (fn === "assessment_claim") { now = jobs.find((j) => !done.includes(j) && a.p_versions.includes(j.version)); if (!now) return { data: [], error: null }; assert.equal(a.p_model, `model/${now.version}`); done.push(now); return { data: [{ job: "j", token: "t", items: 6 }], error: null }; }
    if (fn === "assessment_input") return { data: { center_id: "c", submission_id: "s", level: "B2", skill: "writing", passage: null, answers_hash: "h", engine_version: now.version, exam: now.exam, items: [{ id: "q", type: "open", prompt: "p", answer: "a b c" }], done: [] }, error: null };
    if (fn === "assessment_call_start") { starts.push(a.p_model); return { data: { ok: true, call: 1 }, error: null }; }
    if (fn === "assessment_complete") assert.equal(a.p_result.model, `model/${now.version}`);
    return { data: { ok: true, state: "completed" }, error: null };
  };
  const ai = { configured: () => true, generateJson: async (_p, _s, o) => { used.push([o.feature, o.model]); return { data: {}, usage: { model: o.model, prompt: 1, completion: 1, reasoning: 0, audio: 0, cost: 0.001 } }; } };
  await runAssessments({ rpc, ai, engines, download: async () => null, remove: async () => true }, { budgetMs: 60_000 });
  assert.deepEqual(used, [["speaking_exam", "model/old"], ["writing_exam", "model/new"], ["homework_marking", "model/new"]]);
  assert.deepEqual(starts, ["model/old", "model/new", "model/new"]);
});

test("a PDF is read by the model itself, not by a paid text reader", async () => {
  process.env.OPENROUTER_API_KEY = "k";
  await generateJson([{ inlineData: { mimeType: "application/pdf", data: "eA==" } }], {}, { feature: "extraction", maxOutput: 10 });
  assert.deepEqual(seen[0].body.plugins, [{ id: "file-parser", pdf: { engine: "native" } }]);
  await ask("extraction"); assert.equal(seen[1].body.plugins, undefined);
});

test("the bill adds up every key once, and is not half a bill", async () => {
  assert.equal(await readOpenRouterBill(), "not_used");
  Object.assign(process.env, { OPENROUTER_API_KEY: "a", AI_EXTRACTION_OPENROUTER_API_KEY: "b", AI_LIBRARY_TEXT_OPENROUTER_API_KEY: "b" });
  const keys = { a: { usage_monthly: 1.5, limit: 10 }, b: { usage_monthly: 0.25, limit: 5 } };
  reply = (_q, res) => { const d = keys[seen.at(-1).key]; if (!d) res.statusCode = 500; res.end(JSON.stringify({ data: d })); };
  assert.equal(await readOpenRouterBill(), "ok");
  assert.deepEqual(globalThis.__bill, [{ p_provider: "openrouter", p_month_usd: 1.75, p_limit_usd: 15 }]);
  keys.b.limit = null; assert.equal(await readOpenRouterBill(), "ok"); assert.equal(globalThis.__bill[1].p_limit_usd, null);
  delete keys.b; assert.equal(await readOpenRouterBill(), "failed"); assert.equal(globalThis.__bill.length, 2);
});

test("every setting the code reads is in the release checklist", async () => {
  const { readdirSync } = await import("node:fs");
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
  const code = [...walk(join(ROOT, "src")), join(ROOT, "next.config.ts")].map((f) => readFileSync(f, "utf8")).join("\n");
  const names = new Set([...code.matchAll(/process\.env\.([A-Z][A-Z_0-9]+)/g)].map((m) => m[1]).concat(Object.values(F.AI_KEYS), [...readFileSync(join(ROOT, "src/lib/ai/features.ts"), "utf8").matchAll(/"((?:AI|OPENROUTER|GEMINI|FISH|CENTRE|LIBRARY)_[A-Z_]+)"/g)].map((m) => m[1])));
  const doc = readFileSync(join(ROOT, "docs/RELEASE-0090.md"), "utf8");
  assert.deepEqual([...names].filter((n) => !doc.includes(`\`${n}\``)), []);
});
