// AI cost protection in the app (0081): no paid call without a claim, and
// what a call cost is recorded as it was: billed, free, or unknown.
// The real server actions and provider clients run here against a local
// stand-in for OpenRouter and Fish Audio that counts every request.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, relative } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const db = { claim: null, claims: [], finished: [], other: [], unknown: [], uploads: 0, uploadError: null };
globalThis.__aiCostDb = db;
// what the actions import from the framework and the session
const STUBS = {
  "server-only": "",
  "next/cache": "export const revalidatePath = () => {};",
  mammoth: "export default {};",
  "@/lib/auth/current": `export const ROLE_CANNOT = "role";
    const d = globalThis.__aiCostDb;
    const bucket = { upload: async () => { d.uploads++; return { error: d.uploadError }; }, remove: async () => ({}), createSignedUrl: async () => ({ data: { signedUrl: "x" } }) };
    export const staffWith = async () => ({ workspace: { centerId: "11111111-1111-4111-8111-111111111111" },
      supabase: { storage: { from: () => bucket }, rpc: async (fn, a) => { if (fn !== "claim_ai_once") return { data: null, error: { message: "no " + fn } }; d.claims.push(a); return d.claim(a); } } });`,
  "@/lib/auth/platform": `const d = globalThis.__aiCostDb;
    const bucket = { upload: async () => ({ error: null }), remove: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: "x" } }), createSignedUrl: async () => ({ data: { signedUrl: "x" } }) };
    export const getPlatformContext = async () => ({ userId: "u", supabase: { storage: { from: () => bucket }, rpc: async (fn, a) => { if (fn !== "claim_ai_once") return { data: null, error: { message: "no " + fn } }; d.claims.push(a); return d.claim(a); } } });`,
  "@/lib/supabase/admin": `export const createAdminClient = () => ({ rpc: async (fn, a) => { const d = globalThis.__aiCostDb; if (fn === "finish_ai_usage" || fn === "record_ai_bill") d.finished.push({ fn, ...a }); else d.other.push({ fn, ...a }); return { data: fn === "ai_unknown_costs" ? d.unknown : null, error: null }; } });`,
  "@/lib/audio": `export const AUDIO_BUCKET = "b"; export const LIBRARY_AUDIO = "l"; export const audioUrl = async (_s, path) => (path && !globalThis.__aiCostDb.noFile ? "x" : null);`,
};
registerHooks({
  resolve(spec, ctx, next) {
    if (spec in STUBS) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true, format: "module" };
    let base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : null;
    if (!base && spec.startsWith(".") && ctx.parentURL?.startsWith("file:") && ctx.parentURL.includes("/src/")) base = fileURLToPath(new URL(spec, ctx.parentURL));
    if (base && !existsSync(base) && existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true, format: "module-typescript" };
    return next(spec, ctx);
  },
});

let server, calls, reply;
const hit = () => calls.length;
before(async () => {
  server = createServer((req, res) => {
    if (answerZdr(req, res)) return;   // free, and says nothing about the request
    let body = ""; req.on("data", (c) => { body += c; });
    req.on("end", () => { calls.push({ url: req.url, body }); reply(req, res, calls.length); });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { OPENROUTER_API_KEY: "k", OPENROUTER_BASE_URL: base, OPENROUTER_MODEL: "maker/model", AI_EXTRACTION_MODEL: "google/gemini-3.7-flash", FISH_AUDIO_API_KEY: "k", FISH_AUDIO_BASE_URL: base, AUDIO_SEGMENT_CACHE: "off" });
  process.env.AI_STUDENT_PRIVACY = "confirmed";
  delete process.env.AUDIO_PROVIDER; delete process.env.FISH_AUDIO_MODEL;
});
after(() => server.close());
beforeEach(() => {
  calls = []; db.claims.length = 0; db.finished.length = 0; db.other.length = 0; db.unknown = []; db.uploads = 0; db.uploadError = null;
  db.claim = async () => ({ data: { state: "run", id: 7 }, error: null });
  reply = (req, res) => answer(res, { title: "T", questions: [] });
});
const json = (res, o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
const answer = (res, content, usage = { prompt_tokens: 900, completion_tokens: 1500, cost: 0.0031 }, finish = "stop", silent = false) =>
  json(res, { model: "maker/model", choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: finish }], ...(silent ? {} : { usage }) });
const actions = () => import("../../src/app/(staff)/homework/new/actions.ts");
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };
const upload = () => form({ skill: "reading", level: "B1", file: new File(["1. Pick one"], "w.txt", { type: "text/plain" }) });
const SCRIPT = "Anna: Good morning, how can I help you?\nBen: I would like a ticket to Samarkand, please.";
const last = () => { assert.equal(db.finished.length, 1, "recorded once"); return db.finished[0]; };

test("a refused claim makes no provider call, for every paid action, and says why", async () => {
  const a = await actions();
  for (const message of ["Your centre has no AI plan yet. Ask Jamy to add one.", "Your centre's AI plan has ended. Ask Jamy to renew it.",
    "This AI feature is not in your centre's plan. Ask Jamy to add it.", "Your centre's AI budget for this month is used up."]) {
    db.claim = async () => ({ data: null, error: { message, hint: "ai_plan" } });
    for (const run of [() => a.draftWithAI(form({ skill: "reading", level: "B1", count: "6" })), () => a.draftFromUpload(upload()), () => a.generateAudio(SCRIPT)]) {
      assert.equal((await run()).error, message);
    }
  }
  db.claim = async () => ({ data: null, error: { message: "connection reset", hint: null } });
  assert.match((await a.draftWithAI(form({ skill: "reading" }))).error, /permission/, "a database error refuses too");
  assert.equal(hit(), 0);
  assert.equal(db.finished.length, 0);
  assert.equal(db.uploads, 0);
});

test("a drafted speaking or writing test has the same gate, and leaves gaps to the author", async () => {
  const a = await actions();
  db.claim = async () => ({ data: null, error: { message: "Your centre has no AI plan yet. Ask Jamy to add one.", hint: "ai_plan" } });
  assert.match((await a.draftExam({ exam: "speaking", kind: "", level: "B2", topic: "" })).error, /no AI plan/);
  assert.match((await a.draftExam({ exam: "reading", kind: "", level: "B2", topic: "" })).error, /wrong/);
  assert.equal(hit(), 0);
  db.claim = async () => ({ data: { state: "run", id: 7 }, error: null }); db.claims.length = 0;
  reply = (_q, res) => answer(res, { title: "Trips", part1: ["Do you travel?", ""], part2_topic: "Describe a trip.", part2_points: ["where it was"], part2_ending: "and explain why.", part3: ["Why travel?"] });
  let r = await a.draftExam({ exam: "speaking", kind: "", level: "B2", topic: "travel" });
  let sent = JSON.parse(calls[0].body);
  assert.equal(db.claims[0].p_kind, "generate"); assert.equal(sent.max_tokens, db.claims[0].p_max_output);
  assert.ok(calls[0].body.length / 3 < db.claims[0].p_max_input); assert.match(sent.messages[0].content, /Original content only/);
  assert.equal(r.draft.part1, "Do you travel?"); assert.equal(r.draft.part2, "Describe a trip.\nYou should say:\n- where it was\nand explain why.");
  assert.equal(last().p_ok, true);
  reply = (_q, res) => answer(res, { title: "Visitors", task1: "The chart shows visitors.", task2: "Is tourism good?", figure: { chart: "line", title: "Visitors", columns: ["Year", "A"], rows: [["2010", "5|6"], ["2020"]] } });
  r = await a.draftExam({ exam: "writing", kind: "academic", level: "B2", topic: "" });
  assert.equal(r.draft.table, "Year | A\n2010 | 5/6\n2020 | -", "a missing number is visible, never invented");
  assert.ok(calls[1].body.length / 3 < db.claims[1].p_max_input);
});

test("the claim carries the most the request can cost, and the call stays within it", async () => {
  const a = await actions();
  await a.draftWithAI(form({ skill: "reading", level: "B1", count: "15" }));
  let c = db.claims[0], sent = JSON.parse(calls[0].body);
  assert.deepEqual([c.p_kind, c.p_model, c.p_cost_reported], ["generate", "maker/model", true]);
  assert.equal(sent.max_tokens, c.p_max_output);
  assert.ok(calls[0].body.length / 3 < c.p_max_input, "our prompt fits the input figure");
  await a.draftFromUpload(upload());
  c = db.claims[1]; sent = JSON.parse(calls[1].body);
  assert.equal(c.p_kind, "extract"); assert.equal(sent.max_tokens, c.p_max_output);
  reply = (_q, res) => res.end(Buffer.alloc(4000, 1));
  await a.generateAudio(SCRIPT);
  c = db.claims[2];
  assert.deepEqual([c.p_kind, c.p_model, c.p_max_input, c.p_max_output], ["audio", "fish/s2.1-pro", Buffer.byteLength(SCRIPT), 0]);
});

test("a good draft records its real cost", async () => {
  await (await actions()).draftWithAI(form({ skill: "reading" }));
  const f = last();
  assert.deepEqual([f.fn, f.p_id, f.p_prompt, f.p_completion, f.p_provider_cost, f.p_ok, f.p_charge_unknown], ["finish_ai_usage", 7, 900, 1500, 0.0031, true, false]);
});

test("failed calls: billed, free or unknown, never a guess", async () => {
  const a = await actions(); const go = () => a.draftWithAI(form({ skill: "reading" }));
  const cases = [
    ["unreadable answer: billed", (_q, res) => answer(res, "not json"), 1, [0.0031, false]],
    ["cut off at the limit: billed", (_q, res) => answer(res, "{", undefined, "length"), 1, [0.0031, false]],
    ["refused (400): free", (_q, res) => { res.statusCode = 400; res.end("{}"); }, 1, [null, false]],
    ["busy twice (503): free", (_q, res) => { res.statusCode = 503; res.end("{}"); }, 2, [null, false]],
    ["failed inside (500): unknown, and not sent again", (_q, res) => { res.statusCode = 500; res.end("{}"); }, 1, [null, true]],
    ["the provider behind it broke (502): unknown, and not sent again", (_q, res) => { res.statusCode = 502; res.end("{}"); }, 1, [null, true]],
    ["an error inside an answer, with its cost: billed", (_q, res) => json(res, { error: { code: 502, message: "x" }, usage: { prompt_tokens: 900, completion_tokens: 40, cost: 0.0031 } }), 1, [0.0031, false]],
    ["an error inside an answer, without a cost: unknown", (_q, res) => json(res, { error: { code: 502, message: "x" } }), 1, [null, true]],
    ["an error in the choice, with its cost: billed", (_q, res) => json(res, { choices: [{ error: { message: "x" }, message: { content: "" } }], usage: { prompt_tokens: 900, completion_tokens: 0, cost: 0.0007 } }), 1, [0.0007, false]],
    ["an unusable answer with no usage at all: unknown", (_q, res) => answer(res, "not json", undefined, undefined, true), 1, [null, true]],
    ["gateway gave up (504): unknown, and not sent again", (_q, res) => { res.statusCode = 504; res.end(""); }, 1, [null, true]],
    ["connection lost: unknown, and not sent again", (q) => q.socket.destroy(), 1, [null, true]],
    ["answer broken off: unknown", (_q, res) => { res.setHeader("content-type", "application/json"); res.end('{"model":"m","cho'); }, 1, [null, true]],
  ];
  for (const [name, r, n, want] of cases) {
    calls = []; db.finished.length = 0; reply = r;
    assert.ok((await go()).error, name);
    const f = last();
    assert.equal(hit(), n, name);
    assert.deepEqual([f.p_provider_cost, f.p_charge_unknown], want, name);
    assert.equal(f.p_ok, false, name);
  }
});

test("a good answer: costs in every form reach the record as money, never as zero", async () => {
  const a = await actions();
  for (const [usage, want] of [
    [{ prompt_tokens: 900, completion_tokens: 10, cost: 0.00123456789012 }, [0.001235, false]],   // more decimals than the database reads
    [{ prompt_tokens: 9, completion_tokens: 1, cost: 1e-7 }, [0.000001, false]],
    [{ prompt_tokens: 900, completion_tokens: 10, cost: 0.0001, is_byok: true, cost_details: { upstream_inference_cost: 0.002 } }, [0.0021, false]],
    [{ prompt_tokens: 900, completion_tokens: 10, cost: 0.0001, is_byok: true }, [null, true]],
    [{ prompt_tokens: 900, completion_tokens: 10 }, [null, false]],   // the database prices the tokens, or marks it unknown
    [{}, [null, true]],
  ]) {
    db.finished.length = 0; reply = (_q, res) => answer(res, { title: "T", questions: [] }, usage);
    assert.ok((await a.draftWithAI(form({ skill: "reading" }))).draft);
    assert.deepEqual([last().p_provider_cost, last().p_charge_unknown], want, JSON.stringify(usage));
  }
});

test("a PDF is sent only when its pages are counted and few enough", async () => {
  const { PDFDocument } = await import("pdf-lib"); const a = await actions();
  const make = async (n, useObjectStreams) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage(); return d.save({ useObjectStreams }); };
  const send = (b) => a.draftFromUpload(form({ skill: "reading", level: "B1", file: new File([b], "w.pdf", { type: "application/pdf" }) }));
  assert.match((await send(await make(100, true))).error, /longer than 12 pages/, "a compressed 100-page file");
  assert.match((await send(await make(13, false))).error, /longer than 12 pages/);
  assert.match((await send(Buffer.from("%PDF-1.7\nnot a pdf"))).error, /could not be counted/);
  assert.deepEqual([hit(), db.claims.length], [0, 0], "nothing claimed, nothing sent");
  assert.ok((await send(await make(12, true))).draft);
  assert.equal(hit(), 1);
});

test("audio: the reservation covers what is really sent, and a broken service is not asked twice", async () => {
  const a = await actions();
  const spelled = "Anna: " + "IELTS and more IELTS. ".repeat(60);
  reply = (_q, res) => res.end(Buffer.alloc(4000, 1));
  assert.ok((await a.generateAudio(spelled)).path);
  assert.ok(last().p_prompt > Buffer.byteLength(spelled), "words are spelled out for the voice");
  assert.ok(db.claims[0].p_max_input >= last().p_prompt);
  for (const [code, n, unknown] of [[500, 1, true], [502, 1, true], [503, 3, false], [429, 3, false]]) {
    calls = []; db.finished.length = 0; reply = (_q, res) => { res.statusCode = code; res.end("{}"); };
    assert.ok((await a.generateAudio("Anna: Good morning, how can I help you?")).error);
    assert.deepEqual([hit(), last().p_charge_unknown, last().p_prompt], [n, unknown, 0], String(code));
  }
});

test("audio: spoken turns are paid for even when the recording fails or is not saved", async () => {
  const a = await actions();
  const good = (_q, res) => res.end(Buffer.alloc(4000, 1));
  reply = good;
  assert.ok((await a.generateAudio(SCRIPT)).path);
  const full = last().p_prompt;
  assert.ok(full > 0 && full <= Buffer.byteLength(SCRIPT));

  db.finished.length = 0; db.uploadError = { message: "no space" };
  assert.match((await a.generateAudio(SCRIPT)).error, /could not be saved/);
  assert.deepEqual([last().p_prompt, last().p_ok, last().p_charge_unknown], [full, false, false], "not saved: billed in full");

  db.finished.length = 0; db.uploadError = null;
  reply = (q, res) => (/Samarkand/.test(calls.at(-1).body) ? ((res.statusCode = 400), res.end("{}")) : good(q, res));
  assert.ok((await a.generateAudio(SCRIPT)).error);
  assert.ok(last().p_prompt > 0 && last().p_prompt < full && !last().p_charge_unknown, "one turn refused: the other is billed");

  db.finished.length = 0;
  reply = (q, res) => (/Samarkand/.test(calls.at(-1).body) ? q.socket.destroy() : good(q, res));
  assert.ok((await a.generateAudio(SCRIPT)).error);
  assert.equal(last().p_charge_unknown, true, "one turn lost: the reservation stays");
});

test("every OpenRouter request has a price ceiling that fits the reservation's block", async () => {
  const { MAX_PRICE } = await import("../../src/lib/ai/gemini.ts");
  await (await actions()).draftWithAI(form({ skill: "reading" }));
  assert.deepEqual(JSON.parse(calls[0].body).provider.max_price, MAX_PRICE);
  assert.ok((7500 * MAX_PRICE.prompt + 5000 * MAX_PRICE.completion) / 1e6 <= 0.05, "app.ai_reservation (0082) counts $0.05 for 7,500 in and 5,000 out");
});

test("Jamy's own AI: no call without room in its budget, and the claim carries the size", async () => {
  const tests = await import("../../src/app/(platform)/platform/tests/actions.ts");
  const pods = await import("../../src/app/(platform)/platform/podcasts/actions.ts");
  const ID = "22222222-2222-4222-8222-222222222222";
  const runs = [() => tests.draftSection("reading", 0, "B2", ""), () => tests.recordSection(ID, SCRIPT), () => pods.draftPodcast("C2", "", ""), () => pods.recordPodcast(SCRIPT)];
  const message = "Jamy's own AI budget for this month is used up. Raise it on the Jamy AI page.";
  db.claim = async () => ({ data: null, error: { message } });
  for (const run of runs) assert.equal((await run()).error, message);
  assert.equal(hit(), 0);
  db.claims.length = 0;
  db.claim = async () => ({ data: { state: "run", id: 9 }, error: null });
  for (const i of [0, 2]) {
    calls = []; db.claims.length = 0;
    await runs[i]();
    const sent = JSON.parse(calls[0].body);
    assert.equal(sent.max_tokens, db.claims[0].p_max_output);
    assert.ok(calls[0].body.length / 3 < db.claims[0].p_max_input);
    assert.equal(db.claims[0].p_cost_reported, true);
  }
  db.claims.length = 0; reply = (_q, res) => res.end(Buffer.alloc(4000, 1));
  await runs[1](); await runs[3]();
  for (const c of db.claims) assert.deepEqual([c.p_kind, c.p_model, c.p_max_input], ["audio", "fish/s2.1-pro", Buffer.byteLength(SCRIPT)]);
});

/** claim_ai_once and finish_ai_once in memory (the real ones: supabase/tests/48_ai_total_and_once.sh). */
function onceInMemory() {
  const rows = []; let n = 0; db.other.length = 0;
  db.claim = async (a) => {
    for (const f of db.other.splice(0).filter((x) => x.fn === "finish_ai_once")) Object.assign(rows.find((r) => r.id === f.p_id), { finished: true, result: f.p_result });
    const same = rows.filter((r) => r.print === a.p_fingerprint && r.kind === a.p_kind);
    if (same.some((r) => !r.finished)) return { data: { state: "running" }, error: null };
    const done = same.findLast((r) => (r.attempt === a.p_attempt || !a.p_fresh) && r.result);
    if (done) return { data: { state: "done", result: done.result }, error: null };
    rows.push({ id: ++n, print: a.p_fingerprint, kind: a.p_kind, attempt: a.p_attempt });
    return { data: { state: "run", id: n }, error: null };
  };
}

test("the same request twice is sent and paid once, for every paid action", async () => {
  const a = await actions(), t = await import("../../src/app/(platform)/platform/tests/actions.ts"), p = await import("../../src/app/(platform)/platform/podcasts/actions.ts");
  const id = "33333333-3333-4333-8333-333333333333", other = "44444444-4444-4444-8444-444444444444";
  const ask = (o) => form({ skill: "reading", level: "B1", count: "6", ...o });
  const slow = (req, res) => setTimeout(() => (req.url.includes("tts") ? res.end(Buffer.alloc(2000, 1)) : answer(res, { title: "T", questions: [] })), 60);
  const runs = {
    draft: () => a.draftWithAI(ask({})), upload: () => a.draftFromUpload(upload()), audio: () => a.generateAudio(SCRIPT),
    exam: () => a.draftExam({ exam: "writing", kind: "academic", level: "B2", topic: "" }),
    section: () => t.draftSection("reading", 0, "B2", "x"), podcast: () => p.draftPodcast("B1", "x", "interview"), take: () => p.recordPodcast(SCRIPT),
  };
  for (const [name, run] of Object.entries(runs)) {
    onceInMemory(); reply = slow; calls = []; db.finished.length = 0; db.other.length = 0;
    const alone = await run(); const one = hit(); assert.ok(one > 0, name);
    onceInMemory(); calls = []; db.finished.length = 0; db.other.length = 0;
    const all = await Promise.all(Array.from({ length: 5 }, run));
    assert.equal(hit(), one, `${name}: five at once cost as much as one`);
    assert.equal(all.filter((r) => /already being made/.test(r.error ?? "")).length, 4, name);
    assert.equal(db.finished.length, 1, name); assert.ok(alone);
  }
  // the answer was lost on the way, or the page was reloaded (a new attempt): the same answer, free
  onceInMemory(); reply = (q, res) => slow(q, res); calls = []; db.finished.length = 0;
  const first = await a.draftWithAI(ask({ attempt: id })), again = await a.draftWithAI(ask({ attempt: id }));
  assert.ok(first.draft); assert.deepEqual(again.draft, first.draft); assert.equal(hit(), 1); assert.equal(db.finished.length, 1);
  const reloaded = await a.draftWithAI(ask({ attempt: other })); assert.equal(reloaded.replayed, true); assert.equal(first.replayed, undefined); assert.equal(hit(), 1);
  // another one only when it is asked for, and that one is not made twice either
  const fresh = ask({ attempt: other, fresh: "1" });
  assert.equal((await a.draftWithAI(fresh)).replayed, undefined); assert.equal(hit(), 2);
  assert.equal((await a.draftWithAI(fresh)).replayed, true); assert.equal(hit(), 2);
  await a.draftWithAI(ask({ attempt: other, topic: "trains" })); assert.equal(hit(), 3, "another topic is another request");
  // a failure is not an answer: the same attempt may try again
  reply = (_q, res) => { res.statusCode = 400; res.end(); };
  const r = [await a.draftWithAI(ask({ attempt: id, topic: "z" })), await a.draftWithAI(ask({ attempt: id, topic: "z" }))];
  assert.ok(r.every((x) => /could not process/.test(x.error))); assert.equal(hit(), 5);
  // a recording: a reload gets it again, "Record again" makes a new take, and a file that is gone is made again
  onceInMemory(); reply = slow; calls = [];
  const take = await a.generateAudio(SCRIPT, undefined, undefined, id), once = hit();
  assert.equal((await a.generateAudio(SCRIPT, undefined, undefined, other)).path, take.path); assert.equal(hit(), once);
  assert.notEqual((await a.generateAudio(SCRIPT, take.path, undefined, other, true)).path, take.path); assert.equal(hit(), 2 * once);
  db.noFile = true; await a.generateAudio(SCRIPT, undefined, undefined, id); assert.equal(hit(), 3 * once); db.noFile = false;
  // two files that differ by one byte are two requests, and so is another level
  db.claims.length = 0; reply = slow; onceInMemory();
  const file = (text, level) => a.draftFromUpload(form({ skill: "reading", level, file: new File([text], "w.txt", { type: "text/plain" }) }));
  await Promise.all([file("1. Pick one", "B1"), file("1. Pick two", "B1"), file("1. Pick one", "B2")]);
  assert.equal(new Set(db.claims.map((c) => c.p_fingerprint)).size, 3);
  assert.ok(db.claims.every((c) => /^[0-9a-f]{64}$/.test(c.p_fingerprint)));
});

test("unknown costs: the answer's id is kept, and OpenRouter's later figure replaces the reservation", async () => {
  const { readOpenRouterBill } = await import("../../src/lib/ai/bill.ts"), a = await actions();
  reply = (_q, res) => json(res, { id: "gen-9", choices: [{ message: { content: "{}" } }] });   // answered, no figure
  await a.draftWithAI(form({ skill: "reading", level: "B1", count: "6" }));
  assert.equal(last().p_charge_unknown, true);
  assert.deepEqual(db.other.find((o) => o.fn === "note_ai_ref"), { fn: "note_ai_ref", p_id: 7, p_ref: "gen-9" });
  const figures = { "gen-1": { total_cost: 0.0123, is_byok: false }, "gen-2": { total_cost: 0.001, is_byok: true, upstream_inference_cost: 0.02 },
    "gen-3": { total_cost: 0.001, is_byok: true }, "gen-4": {}, "gen-5": null };
  db.unknown = Object.keys(figures).map((ref, i) => ({ id: i + 1, ref })); db.other.length = 0;
  reply = (req, res) => {
    if (req.url.endsWith("/key")) return json(res, { data: { usage_monthly: 1, limit: 5 } });
    const f = figures[new URL(req.url, "http://x").searchParams.get("id")]; if (!f) { res.statusCode = 404; return res.end("{}"); } json(res, { data: f });
  };
  assert.equal(await readOpenRouterBill(), "ok");
  assert.deepEqual(db.other.filter((o) => o.fn === "reconcile_ai_cost").map((o) => [o.p_id, o.p_cost_usd]), [[1, 0.0123], [2, 0.021]], "a missing figure is never zero");
});

test("OpenRouter's bill: stored as it says, and nothing is stored when it cannot be read", async () => {
  const { readOpenRouterBill } = await import("../../src/lib/ai/bill.ts");
  const say = (o, code = 200) => { reply = (_q, res) => { res.statusCode = code; res.end(JSON.stringify(o)); }; };
  say({ data: { usage_monthly: 1.25, limit: 30 } });
  assert.equal(await readOpenRouterBill(), "ok");
  assert.equal(calls[0].url, "/api/v1/key");
  assert.deepEqual(db.finished[0], { fn: "record_ai_bill", p_provider: "openrouter", p_month_usd: 1.25, p_limit_usd: 30 });
  say({ data: { usage_monthly: 0, limit: null } });
  assert.equal(await readOpenRouterBill(), "ok"); assert.equal(db.finished[1].p_limit_usd, null);
  for (const [o, code] of [[{}, 200], [{ data: {} }, 200], [{ data: { usage_monthly: 1 } }, 500]]) { say(o, code); assert.equal(await readOpenRouterBill(), "failed"); }
  assert.equal(db.finished.length, 2);
});

test("saving an assignment written by hand asks for no AI", async () => {
  await (await actions()).saveDraft({ title: "Mine", skill: "reading", level: "B1", passage: "", groups: [], questions: [] }, "upload");
  assert.equal(hit() + db.claims.length + db.finished.length, 0);
});

// The audit as a test: a new file that reaches a provider fails here until
// it is reviewed (does it claim first?) and added.
test("only the reviewed files reach a paid provider", () => {
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
  const files = walk(join(ROOT, "src")).map((p) => [relative(ROOT, p), readFileSync(p, "utf8")]);
  const using = (re) => files.filter(([p, s]) => !p.startsWith("src/components/") && re.test(s)).map(([p]) => p).sort();   // (components run in the browser and hold no keys)
  assert.deepEqual(using(/openrouter\.ai|generativelanguage\.googleapis|api\.fish\.audio|stt\.speech\.microsoft|QWEN_TTS_URL!|\/jobs`/), ["src/lib/ai/azure-speech.ts", "src/lib/ai/bill.ts", "src/lib/ai/fish.ts", "src/lib/ai/gemini.ts", "src/lib/ai/qwen.ts", "src/lib/ai/zdr.ts", "src/lib/audio-jobs.ts"]);
  assert.deepEqual(using(/process\.env\.(\w*(OPENROUTER|GEMINI|FISH|FISH_AUDIO)_API_KEY|OPENROUTER_MODEL|GEMINI_MODEL)/), [], "keys and models are read through features.ts only");
  assert.deepEqual(using(/\bgenerateJson\b/), ["src/lib/ai/assignment-draft.ts", "src/lib/ai/exam-draft.ts", "src/lib/ai/gemini.ts", "src/lib/ai/podcast-draft.ts", "src/lib/ai/test-draft.ts", "src/lib/assessment/engine.ts", "src/lib/assessment/level-marker.ts", "src/lib/assessment/providers.ts", "src/lib/assessment/speech/level.ts", "src/lib/assessment/speech/providers.ts", "src/lib/assessment/worker.ts", "src/lib/speaking-exam/examiner.ts"]);
  assert.deepEqual(using(/azure-speech["']/), [], "Azure is reached by the calibration script only");
  const admin = ["src/app/(platform)/platform/podcasts/actions.ts", "src/app/(platform)/platform/tests/actions.ts"];
  const centre = "src/app/(staff)/homework/new/actions.ts", examiner = "src/lib/speaking-exam/examiner.ts";
  assert.deepEqual(using(/\b(speak|speakScript|speakWithQwen|generateDraft|extractDraft|generateSection|generatePodcast|generateExam|homeworkGenerator\.(homework|exam)|fileExtractor\.extract)\(/).filter((p) => !p.startsWith("src/lib/ai/")), [...admin, centre, examiner].sort());
  const ex = files.find(([f]) => f === examiner)[1];
  assert.equal((ex.match(/\bspeak\(/g) ?? []).length, 1); assert.ok(ex.indexOf("runOnce<") > 0 && ex.indexOf("runOnce<") < ex.indexOf("await speak("), "the voice claims first");
  assert.equal((ex.match(/\bgenerateJson</g) ?? []).length, 1); assert.ok(ex.indexOf('"claim_followup"') < ex.indexOf("generateJson<"), "a follow-up claims first");
  for (const p of admin) assert.match(files.find(([f]) => f === p)[1], /withAdminAi\(/);
  const src = files.find(([f]) => f === centre)[1];
  assert.equal((src.match(/\brunOnce</g) ?? []).length, 2, "withAi and generateAudio claim first");
  assert.deepEqual(using(/rpc\("claim_(admin_)?ai_request"/), [], "no way round claim_ai_once");
  assert.deepEqual(using(/rpc\("claim_ai_once"/), ["src/lib/ai/once.ts"]);
});
