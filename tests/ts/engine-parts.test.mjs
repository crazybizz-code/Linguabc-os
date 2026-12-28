// The modular engine: routes and strict zero retention, interchangeable
// parts, speech evidence kept apart from language, and candidates that can
// never mark real work. Real clients against local stand-ins; no provider is
// reached and no result says anything about marking quality.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, relative } from "node:path";
import { answerZdr, strictRow, zdrRows } from "./fixtures/zdr.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true, format: "module" };
    let base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : null;
    if (!base && spec.startsWith(".") && ctx.parentURL?.includes("/src/")) base = fileURLToPath(new URL(spec, ctx.parentURL));
    if (base && !existsSync(base) && existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true, format: "module-typescript" };
    return next(spec, ctx);
  },
});
const { generateJson, aiReady } = await import("../../src/lib/ai/gemini.ts");
const { forgetZdrList, strictHostsIn } = await import("../../src/lib/ai/zdr.ts");
const { ROUTES, routeOf } = await import("../../src/lib/ai/routes.ts");
const { analyseSpeech } = await import("../../src/lib/ai/azure-speech.ts");
const { ENGINES, engine } = await import("../../src/lib/assessment/engines.ts");
const { runAssessments } = await import("../../src/lib/assessment/engine.ts");
const { candidate, HEARINGS, WRITING_MODELS } = await import("../../src/lib/assessment/candidates.ts");
const { AZURE_MODEL, azureEvidence } = await import("../../src/lib/assessment/speech/providers.ts");
const { deliveryFacts } = await import("../../src/lib/assessment/speech/evidence.ts");
const { cutAtPauses, readWav, writeWav } = await import("../../src/lib/assessment/speech/wav.ts");
const { fileExtractor, homeworkGenerator } = await import("../../src/lib/ai/drafters.ts");

const GEMINI = "google/gemini-3.7-flash";
let server, zdr, list, sent, reply;
const ok = (_q, res) => res.end(JSON.stringify({ model: "m", choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } }));
before(async () => {
  server = createServer((req, res) => {
    if (req.url.endsWith("/endpoints/zdr")) { list++; if (zdr) return answerZdr(req, res, zdr); res.statusCode = 500; return res.end("no"); }
    const chunks = []; req.on("data", (c) => chunks.push(c));
    req.on("end", () => { const b = Buffer.concat(chunks); sent.push({ url: req.url, headers: req.headers, bytes: b, body: b[0] === 0x7b ? JSON.parse(b) : null }); reply(req, res, sent.length); });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENROUTER_BASE_URL = process.env.AZURE_SPEECH_BASE_URL = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const KEYS = ["OPENROUTER_MODEL", "AI_GENERATION_MODEL", "AI_EXTRACTION_MODEL", "AI_STUDENT_PRIVACY", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "AZURE_SPEECH_PRIVACY", "GEMINI_API_KEY"];
beforeEach(() => { for (const k of KEYS) delete process.env[k]; Object.assign(process.env, { OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed" }); forgetZdrList(); zdr = zdrRows(); list = 0; sent = []; reply = ok; });
const mark = (model, parts = [{ text: "x" }]) => generateJson(parts, {}, { feature: "writing_exam", model, maxOutput: 100, reasoningBudget: 50, temperature: 0.1 });

// ------------------------------------------------------------------ routes and privacy

test("each model is asked the way its host allows, only at its own hosts and price", async () => {
  for (const model of Object.values(WRITING_MODELS)) {
    const r = routeOf(model), n = sent.length;
    await mark(model);
    const b = sent[n].body;
    assert.equal(b.model, model);
    assert.deepEqual(b.provider, { require_parameters: true, max_price: r.maxPrice, only: r.hosts, data_collection: "deny", zdr: true }, model);
    assert.equal(b[r.cap], 150); assert.equal(["max_tokens", "max_completion_tokens"].filter((k) => k in b).length, 1);
    assert.equal("temperature" in b, r.temperature, model);
    assert.deepEqual(b.reasoning, r.reasoning === "effort" ? { effort: "low", exclude: true } : { max_tokens: 50, exclude: true });
    assert.equal(b.models, undefined, "no second model");
  }
  await mark("mistralai/voxtral-small-24b-2507"); assert.equal(sent.at(-1).body.reasoning, undefined, "a model that does not reason is not asked to");
  assert.equal(list, 1, "the list is read once an hour");
  // the pinned release asks exactly as it always did, apart from naming the host
  await mark(GEMINI);
  assert.deepEqual(sent.at(-1).body.provider, { require_parameters: true, max_price: { prompt: 2, completion: 7 }, only: ["some-host/zdr"], data_collection: "deny", zdr: true });
  assert.deepEqual([sent.at(-1).body.temperature, sent.at(-1).body.max_tokens, sent.at(-1).body.reasoning], [0.1, 150, { max_tokens: 50, exclude: true }]);
});

test("strict means strict: a host counts only if it keeps nothing, takes what we send and costs no more", () => {
  const r = routeOf("openai/gpt-6.1-terra"), row = (over) => strictHostsIn([strictRow(r, "azure", over)], r);
  assert.deepEqual(row({}), ["azure"]);
  for (const bad of [{ safety_retention: true }, { safety_retention: undefined }, { tag: "openai" }, { model_id: "openai/gpt-6.1-sol" }, { pricing: { prompt: "0.000002", completion: "0.000005" } },
    { pricing: { prompt: "0.000001", completion: "0.000006" } }, { pricing: undefined }, { pricing: { prompt: null, completion: null } }, { supported_parameters: ["max_tokens", "structured_outputs"] }, { supported_parameters: undefined }])
    assert.deepEqual(row(bad), [], JSON.stringify(bad));
  const m = routeOf("xiaomi/mimo-v2.6-pro");
  assert.deepEqual(strictHostsIn([strictRow(m, "xiaomi"), strictRow(m, "inworld/us")], m), ["inworld/us"], "never the maker's own service");
});

test("fails closed: no strict host, an unreadable list or an unknown model means nothing is sent, and no other model is tried", async () => {
  const refused = async (model, why) => { forgetZdrList(); await assert.rejects(mark(model), { code: "ai_unconfigured", chargeUnknown: false }, why); assert.equal(await aiReady("writing_exam", model), false); };
  zdr = zdrRows().map((e) => (e.model_id === GEMINI ? { ...e, safety_retention: true } : e));   // as it is today
  await refused(GEMINI, "Safety Retention only");
  zdr = zdr.filter((e) => e.model_id !== "openai/gpt-6.1-sol"); await refused("openai/gpt-6.1-sol", "left the list");
  zdr = null; await refused("openai/gpt-6.1-terra", "list unreadable");
  zdr = [{ nonsense: 1 }]; await refused("openai/gpt-6.1-terra", "nonsense");
  zdr = zdrRows(); await refused("some/other-model", "a model nobody looked at"); await refused("constructor", "not a route");
  assert.equal(sent.length, 0);
  // the list is no permission: the person's own confirmation is still needed
  delete process.env.AI_STUDENT_PRIVACY;
  await assert.rejects(mark("openai/gpt-6.1-terra"), { code: "ai_unconfigured" }); assert.equal(await aiReady("writing_exam", "openai/gpt-6.1-terra"), false);
  assert.equal(sent.length, 0);
});

test("drafting: writing homework and reading files are set up apart, and a file goes only to a model that reads it", async () => {
  await homeworkGenerator.homework({ skill: "reading", level: "B1", course: "general", focus: "", topic: "", count: 1 }).catch(() => {});
  assert.equal(sent[0].body.model, "mistralai/mistral-large-4-0"); assert.deepEqual(sent[0].body.provider.only, ["mistral/zdr"]);
  const pdf = { inlineData: { mimeType: "application/pdf", data: "eA==" } }, photo = { inlineData: { mimeType: "image/png", data: "eA==" } };
  await fileExtractor.extract({ file: pdf, skill: "reading", level: "B1", course: "general" }).catch(() => {});
  assert.equal(sent[1].body.model, "openai/gpt-6.1-terra"); assert.equal(sent[1].body.provider.zdr, true);
  assert.equal(homeworkGenerator.homeworkLimit({ skill: "reading", level: "B1", count: 1 }).model, "mistralai/mistral-large-4-0"); assert.equal(fileExtractor.limit(pdf).model, "openai/gpt-6.1-terra");
  process.env.AI_EXTRACTION_MODEL = "mistralai/mistral-large-4-0";   // changes one of them, and takes photos but no PDF
  assert.equal(homeworkGenerator.homeworkLimit({ skill: "reading", level: "B1", count: 1 }).model, "mistralai/mistral-large-4-0");
  assert.deepEqual([fileExtractor.takes(photo), fileExtractor.takes(pdf), fileExtractor.takes({ text: "x" })], [true, false, true]);
  await assert.rejects(generateJson([pdf], {}, { feature: "extraction", maxOutput: 1 }), { code: "ai_unconfigured" });
  assert.equal(sent.length, 2);
  process.env.AI_EXTRACTION_MODEL = "some/other"; assert.equal(await fileExtractor.ready(), false); assert.equal(await homeworkGenerator.ready(), true);
});

// ------------------------------------------------------------------ the engine with its parts

const crit = (names, b) => names.map((name) => ({ name, band: b, comment: "c" }));
const W = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"], L = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy"];
const TALK = "I like the park near my house because it is quiet and green and I can walk there with my friends every evening after school.";
const written = { criteria: crit(W, 6), band: 6, corrections: [], feedback: "Good.", flags: [] };
const heard = { speech: true, transcript: TALK, pronunciation: { band: 6.5, comment: "Easy to follow.", unclear: ["quiet"] }, delivery: ["Steady speed"] };
const language = { criteria: crit(L, 6), corrections: [{ original: "I can walk there", better: "I can go for walks there", why: "natural" }], feedback: "Clear.", flags: [] };
const usage = (o) => ({ model: o.model, prompt: 10, completion: 5, reasoning: 0, audio: 0, cost: 0.001 });
const TONE = new Uint8Array(readFileSync(new URL("fixtures/audio/chrome.webm", import.meta.url)));
const speech = (seconds, rate = 16000) => { const s = new Int16Array(seconds * rate); for (let i = 0; i < s.length; i++) s[i] = Math.round(Math.sin(i / 9) * 8000); return s; };
const WAV = writeWav({ rate: 16000, samples: speech(3) });

/** Runs one job of an engine made of `parts` against a queue that records everything. */
async function run(parts, item, { exam, ai = {}, reply: answer = {} } = {}) {
  const seen = { starts: [], asked: [], saved: null, fail: null, complete: null };
  const e = engine("test-release", "dearest/model", { writing: null, homework: null, speaking: null, ...parts }, { prompt: "test-release", rubrics: "1.1.0" });
  let claimed = false;
  await runAssessments({
    engines: [e], log: () => {}, remove: async () => true, download: async () => TONE,
    rpc: async (fn, a) => {
      const data = fn === "assessment_claim" ? (claimed ? [] : ((claimed = true), [{ job: "j", token: "t", items: 3 }]))
        : fn === "assessment_input" ? { center_id: "c", submission_id: "s", level: "B1", skill: "x", passage: null, answers_hash: "h", engine_version: "test-release", exam, items: [item], done: [] }
        : fn === "assessment_call_start" ? (seen.starts.push(a), { ok: true, call: seen.starts.length })
        : fn === "assessment_item_save" ? ((seen.saved = structuredClone(a)), { ok: true })
        : fn === "assessment_fail" ? ((seen.fail = a), { ok: true, state: "retry" })
        : fn === "assessment_complete" ? ((seen.complete = a), { ok: true }) : null;
      return { data, error: null };
    },
    ai: {
      configured: () => true,
      generateJson: async (p, schema, o) => { seen.asked.push({ parts: p, schema, ...o }); const a = answer[o.model]; if (a instanceof Error) throw a; return { data: a, usage: usage(o) }; },
      ...ai,
    },
  }, { budgetMs: 60_000, maxJobs: 1 });
  return seen;
}
const essay = { id: "q", type: "open", prompt: "Discuss both views.", answer: `${TALK} `.repeat(12) };
const talk = { id: "q", type: "speak", task: "speaking_p1", prompt: "Do you like parks?", audio_path: "p" };
const T = WRITING_MODELS.terra, S = WRITING_MODELS.sol, MIMO = "xiaomi/mimo-v2.6-pro";

test("writing tests and homework are marked by their own parts; a missing part costs nothing and goes to the mentor", async () => {
  const parts = { writing: candidate("sol").writing, homework: candidate("terra").homework };
  const reply = { [S]: written, [T]: written };
  assert.deepEqual((await run(parts, essay, { exam: "writing", reply })).starts.map((s) => s.p_model), [S]);
  const h = await run(parts, essay, { reply });
  assert.deepEqual(h.starts.map((s) => s.p_model), [T]); assert.equal(h.asked[0].feature, "homework_marking"); assert.equal(h.saved.p_item.band, 6);
  const none = await run(parts, talk, { exam: "speaking", reply });
  assert.equal(none.starts.length, 0); assert.equal(none.asked.length, 0);
  assert.equal(none.saved.p_item, null); assert.deepEqual(none.saved.p_flags, ["unassessable"]); assert.ok(none.complete);
});

test("no host for one of the part's models: the job waits, and nothing is registered", async () => {
  const asked = [];
  const r = await run({ homework: candidate("terra").homework }, essay, { ai: { ready: async (f, m) => { asked.push([f, m]); return false; } } });
  assert.deepEqual(asked, [["homework_marking", [T]]]);
  assert.equal(r.starts.length, 0); assert.equal(r.fail.p_code, "ai_unconfigured"); assert.deepEqual(r.fail.p_usage, []);
});

test("speaking in two steps: one hears the recording, the other reads the words, and neither does the other's work", async () => {
  const { speaking } = candidate("mimo+terra");
  const r = await run({ speaking }, talk, { exam: "speaking", ai: { toWav: async () => WAV }, reply: { [MIMO]: heard, [T]: language } });
  assert.deepEqual(r.starts.map((s) => s.p_model), [MIMO, T]); assert.ok(r.starts[0].p_max_audio >= 96 && !r.starts[1].p_max_audio, "each call reserves for itself");
  const [ear, eye] = r.asked;
  assert.equal(ear.parts[1].inlineData.mimeType, "audio/wav"); assert.ok(ear.parts.every((p) => !p.text?.includes(talk.prompt)));
  assert.ok(!eye.parts.some((p) => p.inlineData), "the text judge gets no recording");
  assert.doesNotMatch(eye.parts[0].text, /Easy to follow|6\.5|pronunciation/i, "and is not told the pronunciation");
  assert.deepEqual(eye.schema.properties.criteria.items.properties.name.enum, L);
  assert.match(ear.system, /never how close they are to a native speaker/);
  const it = r.saved.p_item;
  assert.deepEqual(it.criteria.map((c) => [c.name, c.band]), [...L.map((n) => [n, 6]), ["Pronunciation", 6.5]]); assert.equal(it.band, 6); assert.equal(it.transcript, TALK);
  assert.equal(r.saved.p_usage.length, 2, "both calls are recorded");
});

test("pronunciation is never taken from a transcript", async () => {
  const { speaking } = candidate("voxtral+terra"), V = "mistralai/voxtral-small-24b-2507", ai = { toWav: async () => WAV };
  // the listener could not judge it: no result, the mentor marks
  let r = await run({ speaking }, talk, { ai, reply: { [V]: { ...heard, pronunciation: { band: null, comment: "Too noisy.", unclear: [] } }, [T]: language } });
  assert.equal(r.saved.p_item, null); assert.ok(r.saved.p_flags.includes("unassessable"));
  // the text model gives one anyway: the whole answer is refused
  r = await run({ speaking }, talk, { ai, reply: { [V]: heard, [T]: { ...language, criteria: [...language.criteria, { name: "Pronunciation", band: 7, comment: "" }] } } });
  assert.equal(r.fail.p_code, "invalid_output"); assert.equal(r.saved, null);
  // nothing was heard: the text judge is not even asked
  r = await run({ speaking }, talk, { ai, reply: { [V]: { ...heard, speech: false }, [T]: language } });
  assert.equal(r.asked.length, 1); assert.equal(r.saved.p_item, null);
});

test("a recording in a format nobody checked is not sent", async () => {
  const r = await run({ speaking: candidate("mimo+terra").speaking }, talk, { reply: { [MIMO]: heard, [T]: language } });   // without a converter
  assert.equal(r.starts.length, 0); assert.equal(r.saved.p_item, null);
});

// ------------------------------------------------------------------ Azure, as evidence only

const best = (words, over = {}) => ({ RecognitionStatus: "Success", NBest: [{ Lexical: words.map((w) => w[0]).join(" "), Display: "Tidied.", Confidence: 0.9, AccuracyScore: 82, FluencyScore: 90, ProsodyScore: 70, CompletenessScore: 100, PronScore: 81, Words: words.map(([Word, at, AccuracyScore]) => ({ Word, Offset: at * 1e7, Duration: 4e6, AccuracyScore, ErrorType: "None" })), ...over }] });
const azureOn = () => Object.assign(process.env, { AZURE_SPEECH_KEY: "az", AZURE_SPEECH_REGION: "westeurope", AZURE_SPEECH_PRIVACY: "confirmed" });

test("Azure: nothing is sent until its own privacy setting is confirmed", async () => {
  process.env.AZURE_SPEECH_KEY = "az"; process.env.AZURE_SPEECH_REGION = "westeurope";
  await assert.rejects(analyseSpeech(WAV, { model: AZURE_MODEL }), { code: "ai_unconfigured" });
  azureOn(); process.env.AZURE_SPEECH_REGION = "evil.example/";
  await assert.rejects(analyseSpeech(WAV, { model: AZURE_MODEL }), { code: "ai_unconfigured" }); assert.equal(sent.length, 0);
});

test("Azure: a long recording goes in pieces, its times join up, and every second sent is counted", async () => {
  azureOn();
  const samples = speech(70); samples.fill(0, 25 * 16000, 26 * 16000);   // a pause at 25 s
  const pieces = cutAtPauses({ rate: 16000, samples }, 28);
  assert.ok(pieces.every((p) => p.wav.samples.length <= 28 * 16000)); assert.equal(pieces.reduce((n, p) => n + p.wav.samples.length, 0), samples.length);
  assert.ok(pieces[1].from >= 25 && pieces[1].from <= 26, "cut in the pause, not in a word");
  reply = (_q, res, n) => res.end(JSON.stringify(n === 1 ? best([["hello", 1, 90], ["there", 1.5, 40]]) : n === 2 ? best([["again", 2, 95]]) : { RecognitionStatus: "NoMatch" }));
  const { data, usage: u } = await analyseSpeech(writeWav({ rate: 16000, samples }), { model: AZURE_MODEL });
  assert.equal(sent.length, 3); assert.ok(readWav(new Uint8Array(sent[0].bytes)));
  const ask = JSON.parse(Buffer.from(sent[0].headers["pronunciation-assessment"], "base64"));
  assert.equal(ask.ReferenceText, "", "free speech: nothing to compare the words with");
  assert.deepEqual([u.audio, u.prompt, u.cost], [70 * 32, 70 * 32, null], "priced by the database's own list");
  const e = azureEvidence(data, 70);
  assert.equal(e.transcript, "hello there again"); assert.ok(e.words[2].start > 27); assert.deepEqual(e.pronunciation.unclear, ["there"]);
  assert.match(deliveryFacts(e).join("; "), /1 pauses of a second or more/);
});

test("Azure's scores are evidence and never a band", async () => {
  azureOn(); reply = (_q, res) => res.end(JSON.stringify(best(TALK.replace(".", "").split(" ").map((w, i) => [w, i * 0.5, 99]), { AccuracyScore: 100, ProsodyScore: 100, FluencyScore: 100 })));
  const r = await run({ speaking: candidate("azure+terra").speaking }, talk, { ai: { toWav: async () => WAV, speech: analyseSpeech }, reply: { [T]: language } });
  assert.deepEqual(r.starts.map((s) => [s.p_model, s.p_cost_reported]), [[AZURE_MODEL, false], [T, true]], "counted under the same limit as everything else");
  assert.equal(r.saved.p_item, null, "a perfect score still leaves pronunciation to the mentor");
  const marked = await candidate("azure+terra").speaking.mark({ feature: "speaking_exam", task: "speaking_p1", prompt: "p", level: null, file: TONE },
    { toWav: async () => WAV, speech: analyseSpeech, generateJson: async (_p, _s, o) => ({ data: language, usage: usage(o) }) }, async (c) => (await c.send()).data);
  assert.deepEqual(marked.partial, { "Fluency and Coherence": 6, "Lexical Resource": 6, "Grammatical Range and Accuracy": 6, Pronunciation: null });
  assert.deepEqual(marked.evidence.pronunciation.scores, { accuracy: 100, fluency: 100, prosody: 100 }); assert.equal(marked.evidence.pronunciation.band, null);
});

test("Azure: a failure half way is billed for what was sent; a refusal of the first piece is free", async () => {
  azureOn(); const long = writeWav({ rate: 16000, samples: speech(40) });
  reply = (_q, res, n) => { if (n === 2) res.statusCode = 429; res.end(JSON.stringify(best([["a", 0, 90]]))); };
  await assert.rejects(analyseSpeech(long, { model: AZURE_MODEL }), (e) => e.code === "ai_busy" && e.usage.audio > 0 && !e.usage.unknown);
  sent = []; reply = (_q, res) => { res.statusCode = 401; res.end("{}"); };
  await assert.rejects(analyseSpeech(long, { model: AZURE_MODEL }), (e) => e.code === "ai_auth" && !e.usage); assert.equal(sent.length, 1);
  reply = (q) => q.socket.destroy();
  await assert.rejects(analyseSpeech(long, { model: AZURE_MODEL }), (e) => e.usage.unknown === true);
});

// ------------------------------------------------------------------ candidates stay candidates

test("candidates cover the agreed comparison and cannot mark real work", () => {
  assert.deepEqual(Object.values(WRITING_MODELS), ["openai/gpt-6.1-sol", "openai/gpt-6.1-terra", "anthropic/claude-sonnet-5.6", "anthropic/claude-opus-5.5", "mistralai/mistral-large-4-0"]);
  for (const h of HEARINGS) for (const j of Object.keys(WRITING_MODELS)) { const c = candidate(`${h}+${j}`); assert.equal(c.models.length, 2); assert.equal(c.writing, null); assert.ok(c.speaking); }
  for (const bad of ["", "gpt", "terra+terra", "azure", "azure+", "azure+terra+sol", "toString", "mimo+constructor"]) assert.equal(candidate(bad), null, bad);
  for (const c of [...Object.keys(WRITING_MODELS), "voxtral+sol", "mimo+sol"]) for (const m of candidate(c).models) assert.ok(ROUTES[m]);
  // the app runs published releases only, and nothing in it can reach a candidate or Azure
  assert.deepEqual(ENGINES.map((e) => [e.version, e.model]), [["assess-2026-12.2", GEMINI], ["assess-2026-12.3", GEMINI], ["assess-2027-01.1", "openai/gpt-6.1-terra"], ["assess-2027-01.2", "openai/gpt-6.1-terra"]]);
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
  const using = (re) => walk(join(ROOT, "src")).filter((p) => re.test(readFileSync(p, "utf8"))).map((p) => relative(ROOT, p));
  assert.deepEqual(using(/from "[^"]*\/candidates(\.ts)?"/), []); assert.deepEqual(using(/from "[^"]*\/azure-speech(\.ts)?"/), []);
});
