// The calibration script spends real money from outside the app: every call
// must first be registered with the overall AI limit (0090). The real script
// runs here against a stand-in for the database and for OpenRouter.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let server, base, log, room;
const W = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"], crit = (names) => names.map((name) => ({ name, band: 6, comment: "c" }));
const LONG = "I went to the river with my brother and we stayed there for a long time because the weather was good. ".repeat(16).trim();
/** What each kind of request gets back; {} for the probes' own tests. */
let good = false;
function answer(body) {
  if (!good) return {};
  const p = body.response_format.json_schema.schema.properties;
  if (p.transcript && p.pronunciation) return { speech: true, transcript: "I went to the river with my brother", pronunciation: { band: 6, comment: "Clear.", unclear: [] }, delivery: ["steady"] };
  const names = p.criteria.items.properties.name.enum ?? W;
  return { band: 6, criteria: crit(names), corrections: [], feedback: "Good. Add an example.", flags: [] };
}
before(async () => {
  server = createServer((req, res) => {
    if (answerZdr(req, res)) return;
    let b = ""; req.on("data", (c) => { b += c; });
    req.on("end", () => {
      const name = req.url.split("/").pop(); log.push({ name, body: JSON.parse(b || "{}") });
      res.setHeader("content-type", "application/json");
      if (name === "claim_calibration_ai") {
        if (room-- > 0) return res.end(String(log.length));
        res.statusCode = 400; return res.end(JSON.stringify({ message: "Jamy's overall AI limit is reached, so AI is paused. Tell Jamy.", code: "P0001" }));
      }
      if (name === "completions") return res.end(JSON.stringify({ model: "fake/m", choices: [{ message: { content: JSON.stringify(answer(JSON.parse(b))) } }], usage: { prompt_tokens: 9, completion_tokens: 9, cost: 0.002 } }));
      res.end("null");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => { log = []; room = 99; good = false; });
const run = (env, args = ["--max-usd", "5"]) => script(env, ["probes", "--out", join(tmpdir(), `probes-${process.pid}.json`), ...args]);
const script = (env, args) => new Promise((resolve) => {
  const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/assessment-calibration.mjs", ...args],
    { cwd: ROOT, env: { PATH: process.env.PATH, OPENROUTER_BASE_URL: base, OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed", ...env } });
  let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  p.on("close", (code) => resolve({ code, out }));
});
const DB = () => ({ NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "s" });
const sent = () => log.filter((l) => l.name === "completions").length;

test("no database, production, or no limit for the run: nothing is sent", async () => {
  const r = await Promise.all([run({}), run({ NEXT_PUBLIC_SUPABASE_URL: "https://qycffcuuavtlojkxrkiz.supabase.co", SUPABASE_SECRET_KEY: "s" }), run({ ...DB(), NEXT_PUBLIC_APP_STAGE: "production" }), run(DB(), [])]);
  assert.deepEqual(r.map((x) => x.code), [2, 2, 2, 2]);
  assert.match(r[0].out, /counted there/); assert.match(r[1].out, /never runs against production/); assert.match(r[2].out, /never runs/); assert.match(r[3].out, /max-usd is required/);
  assert.equal(log.length, 0);
});

test("every call is registered first and its cost recorded; a full limit ends the run", async () => {
  room = 3;
  const r = await run(DB());
  assert.match(r.out, /stopped after 3 of 9: Jamy's overall AI limit is reached/);
  assert.equal(sent(), 3);
  assert.deepEqual(log.map((l) => l.name), [...Array(3).fill(["claim_calibration_ai", "completions", "finish_ai_usage"]).flat(), "claim_calibration_ai"]);
  const [claim, , done] = log;
  assert.equal(claim.body.p_max_output, 3024); assert.ok(claim.body.p_max_input > 500);
  assert.equal(done.body.p_provider_cost, 0.002); assert.equal(done.body.p_id, 1);
});

test("a database without 0090 means no calls", async () => { room = 0; await run(DB()); assert.equal(sent(), 0); });

// The whole way with invented work and a stand-in AI: it shows that the
// steps fit together, and that such results can never pass for evidence.
test("from sheets to comparison, with a stand-in AI", async () => {
  good = true;
  const dir = mkdtempSync(join(tmpdir(), "calib-")), at = (f) => join(dir, f), read = (f) => JSON.parse(readFileSync(at(f), "utf8"));
  const ok = async (...args) => { const r = await script(DB(), args); assert.equal(r.code, 0, `${args[0]}: ${r.out}`); return r.out; };
  try {
    const base = { anonymised: true, consent: true, level: "B2" };
    const records = [...[1, 2, 3, 4].map((i) => ({ id: `w${i}`, type: "open", task: "writing_task2", prompt: "Is travel good? Discuss.", answer: `${LONG} Number ${i}.`, ...base })),
      ...[1, 2, 3].map((i) => ({ id: `s${i}`, type: "speak", task: "speaking_part1", prompt: "Do you travel?", audio_file: `s${i}.webm`, ...base }))];
    for (const i of [1, 2, 3]) cpSync(join(ROOT, "tests/ts/fixtures/audio/chrome.webm"), at(`s${i}.webm`));
    writeFileSync(at("data.json"), JSON.stringify({ version: 1, records }));
    assert.equal((await script(DB(), ["run", at("data.json"), "--split", "dev", "--max-usd", "1"])).code, 2, "nothing is marked before the mentors have");
    await ok("prepare", at("data.json"), "--seed", "spring");
    assert.equal((await script(DB(), ["prepare", at("data.json"), "--seed", "summer"])).code, 2, "sheets are made once");
    assert.deepEqual(readdirSync(at("sheets")).sort(), ["A", "B", "key.json"]); assert.ok(existsSync(at("sheets/B/B-S003.webm"))); assert.equal(readdirSync(at("sheets/A")).length, 7, "3 recordings, 2 tables, 2 marking pages");
    for (const r of ["A", "B"]) for (const k of ["writing", "speaking"]) {
      const f = at(`sheets/${r}/${r}-${k}.csv`), t = readFileSync(f, "utf8");
      writeFileSync(f, t.replace(/"","","","","","",""(\r\n|$)/g, '"6","6","6","6","6","5",""$1'));
    }
    assert.equal((await script(DB(), ["marks", at("data.json"), `A=${at("sheets/A/A-writing.csv")}`, `B=${at("sheets/B/B-writing.csv")}`])).code, 2, "the recordings are missing");
    await ok("marks", at("data.json"), ...["A", "B"].map((r) => `${r}=${at(`sheets/${r}/${r}-writing.csv`)},${at(`sheets/${r}/${r}-speaking.csv`)}`));
    assert.equal(log.length, 0, "all of that is free");
    const go = (c, ...more) => ok("run", at("data.json"), "--split", "holdout", "--max-usd", "1", "--candidate", c, "--out", at(`${c}.json`), ...more);
    await go("terra", "--repeat", "1");
    // the holdout set serves one set-up once
    log = []; for (const [c, ...more] of [["mistral"], ["terra"], ["terra", "--first", "1"]]) { const r = await script(DB(), ["run", at("data.json"), "--split", "holdout", "--max-usd", "1", "--candidate", c, "--out", at("again.json"), ...more]); assert.equal(r.code, 2, r.out); }
    assert.equal(log.length, 0);
    await ok("run", at("data.json"), "--split", "holdout", "--max-usd", "1", "--candidate", "terra", "--add", at("terra.json"), "--out", at("same.json"), "--repeat", "1"); assert.equal(log.length, 0, "nothing is paid for twice"); assert.deepEqual(read("same.json").rows, read("terra.json").rows);
    await go("mistral", "--not-for-gate"); assert.match(await ok("report", at("data.json"), at("mistral.json")), /had served another set-up/);
    // screening, then the rest
    log = []; await ok("run", at("data.json"), "--split", "dev", "--max-usd", "1", "--candidate", "terra", "--first", "1", "--out", at("d1.json")); assert.equal(log.filter((l) => l.name === "completions").length, 1);
    await ok("run", at("data.json"), "--split", "dev", "--max-usd", "1", "--candidate", "terra", "--add", at("d1.json"), "--out", at("d2.json")); assert.equal(log.filter((l) => l.name === "completions").length, 2, "only the one that was missing"); assert.equal(read("d2.json").rows.length, 2);
    log = [];
    const t = read("terra.json"); assert.equal(t.rows.length, 4, "2 answers, one of them three times"); assert.ok(t.rows.every((r) => r.ai?.band === 6 && r.cost === 0.002), JSON.stringify(t.rows[0]));
    assert.deepEqual([...new Set(log.filter((l) => l.name === "completions").map((l) => l.body.model))], []);
    const call = t.rows[0].usage[0]; assert.deepEqual([call.prompt, call.completion, call.reasoning, call.tries, call.cost], [9, 9, 0, 1, 0.002]); assert.ok(call.ms >= 0);
    log = []; await go("mimo+terra"); const m = read("mimo+terra.json"); assert.ok(m.rows[0].usage[0].seconds > 0, "the length of the recording"); assert.equal(m.rows[0].usage[1].seconds, undefined); assert.equal(m.rows[0].cost, 0.004, "two calls, both counted"); assert.equal(m.rows[0].ai.criteria.Pronunciation, 6);
    const heard = log.find((l) => l.name === "completions").body; assert.equal(heard.messages.at(-1).content.find((c) => c.type === "input_audio").input_audio.format, "wav", "a webm is converted first");
    assert.equal(log.filter((l) => l.name === "claim_calibration_ai").length, 2 * m.rows.length);
    // Azure is counted in the same place; without its settings nothing is sent
    log = []; const z = await go("azure+terra", "--not-for-gate"); assert.match(z, /counted/); assert.ok(read("azure+terra.json").rows.every((r) => r.error === "ai_unconfigured" && r.cost === 0)); assert.equal(log.filter((l) => l.name === "completions").length, 0);
    const report = await ok("report", at("data.json"), at("terra.json")); assert.match(report, /NOT READY/); assert.match(report, /a stand-in AI made these results/); assert.match(report, /need 80/);
    const cmp = await ok("compare", at("data.json"), at("terra.json"), at("mistral.json"), at("mimo+terra.json")); assert.equal(JSON.parse(cmp.slice(0, cmp.lastIndexOf("}") + 1)).writing.suggested, null);
    assert.equal((await script(DB(), ["run", at("data.json"), "--split", "dev", "--max-usd", "1", "--candidate", "gpt"])).code, 2);
    // changed afterwards: the results no longer belong to it
    const d = read("data.json"); d.records.find((r) => r.split === "holdout" && r.type === "open").answer += " More."; writeFileSync(at("data.json"), JSON.stringify(d));
    assert.match(await ok("report", at("data.json"), at("terra.json")), /another version of the dataset/);
    log = []; const small = await script(DB(), ["run", at("data.json"), "--split", "holdout", "--max-usd", "0.051", "--candidate", "terra", "--not-for-gate", "--out", at("x.json")]);
    assert.match(small.out, /the limit is \$0.051/); assert.equal(log.filter((l) => l.name === "completions").length, 1, "stops before a call that might pass the limit"); assert.equal(read("x.json").rows.filter((r) => r.error === "not_run").length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
