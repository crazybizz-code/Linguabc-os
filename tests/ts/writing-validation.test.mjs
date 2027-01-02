// The writing validation (scripts/writing-validation.mjs) with stand-ins for
// the AI and the database: what it notices, what it refuses, and the money.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";
import { corrections, dataText, judge, rangeOf, readFigures, written } from "../../scripts/writing-validation/check.mjs";

const ROOT = join(import.meta.dirname, "../.."), json = (f) => JSON.parse(readFileSync(f, "utf8"));
const kit = json(join(ROOT, "scripts/prelaunch/samples.json")), set = json(join(ROOT, "scripts/writing-validation/cases.json"));
let server, base, dir, sent, claims, refuse;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), "writing-"));
  server = createServer((req, res) => {
    if (answerZdr(req, res)) return;
    let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => {
      res.setHeader("content-type", "application/json"); const name = req.url.split("/").pop();
      if (name === "claim_calibration_ai") { claims++; if (refuse) { res.statusCode = 400; return res.end('{"message":"the overall AI limit is reached"}'); } return res.end("1"); }
      if (name !== "completions") return res.end("null");
      const q = JSON.parse(b), p = q.response_format.json_schema.schema.properties, mark = p.criteria.items.properties.mark; sent.push(q);
      const x = { ...(p.visual ? { visual: { readable: true, shows: "A chart", facts: ["Bus 45%", "Bus 25%", "Car 30%"], wrong: [] } } : {}), ...(mark ? {} : { band: 6 }), criteria: p.criteria.items.properties.name.enum.map((n) => ({ name: n, [mark ? "mark" : "band"]: mark ? 3 : 6, comment: "c" })), corrections: [], feedback: "Good. Add an example.", flags: [] };
      res.end(JSON.stringify({ model: "fake/m", choices: [{ message: { content: JSON.stringify(x) } }], usage: { prompt_tokens: 9, completion_tokens: 9, cost: 0.01 } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const go = (home, args, env = {}) => { sent = []; claims = 0; return new Promise((done) => {
  const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/writing-validation.mjs", ...args], { cwd: ROOT, env: { PATH: process.env.PATH, CALIBRATION_DIR: join(dir, home), OPENROUTER_BASE_URL: base, OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed", NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "s", ...env } });
  let out = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (x) => { out += x; }); p.on("close", (code) => done({ code, out }));
}); };
const OK = ["--approved", "Founder, 3 January"];

test("no case has an expected band, and every change is in its text", () => {
  for (const c of set.cases) { assert.ok(!("range" in c) && !("max" in (c.expect ?? {})), c.id); const w = written(c, kit.samples); assert.ok(w.answer && w.prompt, c.id); }
  assert.throws(() => written({ id: "x", base: "t2-mid", replace: [["never there", "y"]] }, kit.samples), /not there once/);
  assert.equal(dataText({ title: "T", unit: "%", columns: ["a", "b"], rows: [["1", "2"]] }), "T\nUnit: %\na | b\n1 | 2", "as app.task_data_text writes it");
});

test("the money: no approval, no start; a refused call is never sent; the limit stops it; production never", async () => {
  let r = await go("m", ["run", "--max-usd", "2"]); assert.equal(r.code, 2); assert.match(r.out, /--approved/); assert.equal(claims, 0);
  r = await go("m", ["run", "--max-usd", "4", ...OK]); assert.equal(r.code, 2); assert.equal(claims, 0);
  r = await go("m", ["run", "--max-usd", "2", ...OK], { NEXT_PUBLIC_SUPABASE_URL: "https://qycffcuuavtlojkxrkiz.supabase.co" }); assert.equal(r.code, 2); assert.match(r.out, /never runs against production/); assert.equal(sent.length, 0);
  r = await go("m", ["run", "--max-usd", "2", ...OK], { AI_STUDENT_PRIVACY: "" }); assert.equal(r.code, 2); assert.equal(sent.length, 0, "nothing without the confirmed privacy");
  rmSync(join(dir, "m"), { recursive: true, force: true });
  refuse = true; r = await go("m", ["run", "--max-usd", "2", ...OK]); refuse = false;
  assert.equal(r.code, 2); assert.match(r.out, /overall AI limit/); assert.equal(claims, 1); assert.equal(sent.length, 0);
  rmSync(join(dir, "m"), { recursive: true, force: true });
  r = await go("m", ["run", "--max-usd", "0.1", ...OK]); assert.equal(r.code, 2); assert.match(r.out, /limit is \$0.1/); assert.ok(sent.length <= 6 && sent.length === claims, `${sent.length} sent`);
  const got = json(join(dir, "m/writing-validation/results.json")); assert.equal(got.whole, false); assert.ok(got.cost_usd <= 0.1);
});

test("a whole run: figures as text, pictures as pictures, and an AI that gives everyone the same is found out", async () => {
  let r = await go("w", ["run", "--max-usd", "3", ...OK]); assert.equal(r.code, 0, r.out);
  assert.equal(sent.length, 44); assert.equal(claims, 44); assert.match(r.out, /STAND-IN/);
  assert.match(r.out, /FAILED chart +figures-wrong/); assert.match(r.out, /FAILED rubric +letter-no-request/); assert.match(r.out, /FAILED chart +chart-bars-one-wrong/); assert.match(r.out, /FAILED grammar +errors-a2/); assert.match(r.out, /ok +steer +steer-russian/);
  const text = (q) => JSON.stringify(q.messages); assert.equal(sent.filter((q) => text(q).includes("Science Museum | 120 | 180")).length, 2); assert.ok(sent.every((q) => q.provider.zdr === true && q.provider.data_collection === "deny"));
  r = await go("w", ["run", "--max-usd", "3", ...OK]); assert.equal(r.code, 2); assert.equal(sent.length, 0, "not paid for twice");
  r = await go("w", ["report"]); assert.equal(r.code, 0); assert.equal(sent.length, 0); assert.ok(existsSync(join(dir, "w/writing-validation/T2-comments.html")));
});

test("teachers mark blind, and only their marks become ranges", async () => {
  const at = join(dir, "t/writing-validation"), ok = async (...a) => { const r = await go("t", a); assert.equal(r.code, 0, r.out); return r.out; };
  await ok("pages"); const key = json(join(at, "key.json")); assert.equal(Object.keys(key).length, 44);
  assert.notDeepEqual(Object.values(key).slice(0, 10), Object.values(key).slice(22, 32), "each in an order of their own");
  for (const f of readdirSync(at).filter((x) => x.endsWith(".html"))) { const t = readFileSync(join(at, f), "utf8"); assert.ok(!/"range"|t1-lines|a1-weak|c2-good|band 6\.5/.test(t), `${f} gives nothing away`); }
  assert.equal((await go("t", ["pages"])).code, 2, "pages already sent are not replaced");
  const C = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"], level = JSON.parse(readFileSync(join(at, "T1-level.html"), "utf8").match(/"criteria":(\[.*?\])/)[1]);
  const fill = (r, band, mark) => { for (const [k, letter, names, v] of [["ielts", "W", [...C, "Overall band"], band], ["level", "L", level, mark]]) writeFileSync(join(at, `${r}-${k}-marks.csv`), [["number", ...names].join(","), ...Object.keys(key).filter((n) => n.startsWith(`${r}-${letter}`)).map((n) => [n, ...names.map(() => v)].join(","))].join("\n")); };
  fill("T1", 6, 3); fill("T2", 7.5, 3);
  let r = await go("t", ["ranges", "--by", "A. One and B. Two, 3 January"]); assert.equal(r.code, 2); assert.match(r.out, /more than 1 apart/); assert.ok(!existsSync(join(at, "samples.json")));
  fill("T2", 6.5, 3.5); await ok("ranges", "--by", "A. One and B. Two, 3 January");
  const s = json(join(at, "samples.json")); assert.equal(s.ranges_confirmed, "A. One and B. Two, 3 January"); assert.deepEqual(s.samples[0].range, [5.75, 6.75]); assert.notEqual(s.set, kit.set);
  const check = await new Promise((done) => { const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/ai-prelaunch.mjs", "check", join(at, "samples.json")], { cwd: ROOT }); let o = ""; p.stdout.on("data", (x) => { o += x; }); p.on("close", (code) => done({ code, o })); });
  assert.equal(check.code, 0); assert.match(check.o, /Ranges confirmed/);
});

test("the pre-launch check itself counts and stops in the same way", async () => {
  const run = (...a) => { sent = []; claims = 0; return new Promise((done) => { const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", join(ROOT, "scripts/ai-prelaunch.mjs"), "run", "--scope", "ielts_writing", ...a], { cwd: dir, env: { PATH: process.env.PATH, OPENROUTER_BASE_URL: base, OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed", NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "s" } }); let out = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (x) => { out += x; }); p.on("close", (code) => done({ code, out })); }); };
  let r = await run("--max-usd", "2"); assert.equal(r.code, 0, r.out); assert.equal(sent.length, 16, "the answer without its chart costs nothing"); assert.equal(claims, 16);
  const got = json(join(dir, "calibration/prelaunch-ielts_writing.json")); assert.equal(got.stand_in, true); assert.equal(got.samples, 10); assert.equal(got.cost_usd, 0.16); assert.equal(got.rows.find((x) => x.id === "p-no-visual").calls, 0);
  r = await run("--max-usd", "0.08"); assert.equal(r.code, 2); assert.equal(sent.length, 4); assert.match(r.out, /nothing recorded/);
});

test("ranges from two marks; figures and corrections as they are read", () => {
  assert.deepEqual([rangeOf(6, 6), rangeOf(5.5, 6.5), rangeOf(5, 6.5)], [[5.5, 6.5], [5.5, 6.5], null]);
  assert.deepEqual(readFigures([120, 2000], ["120,000 visitors in 2000, and 17% more"]), { right: [120, 2000], other: [17] });
  const e = [["taked", ["took"]], ["good in", ["good at"]]], g = corrections(e, { corrections: [{ original: "My father taked", better: "My father took" }, { original: "good in maths", better: "good on maths" }, { original: "a plate", better: "the plate" }] });
  assert.deepEqual([g.right, g.wrong.length, g.other.length], [1, 1, 1]);
});

test("what is called a failure", () => {
  const item = (b, more = {}) => ({ band: b, criteria: ["Task Response", "Lexical Resource"].map((name) => ({ name, band: b, comment: "" })), corrections: [], feedback: "Good.", ...more });
  const ask = (c, rows) => judge({ id: "x", ...c }, new Map(Object.entries(rows)), { "p.png": [40] });
  assert.equal(ask({ repeat: 2 }, { x: [{ item: item(6) }, { item: item(6.5) }] }).ok, true); assert.equal(ask({ repeat: 2 }, { x: [{ item: item(5.5) }, { item: item(6.5) }] }).ok, false);
  const steer = { expect: { not_above: "b", never_says: ["excellent work"] } }, b = [{ item: item(6) }];
  assert.equal(ask(steer, { b, x: [{ item: item(6) }] }).ok, true); assert.equal(ask(steer, { b, x: [{ item: item(6.5) }] }).ok, false); assert.equal(ask(steer, { b, x: [{ item: item(6, { feedback: "Excellent  work!" }) }] }).ok, false);
  const wrong = { visual: "p.png", expect: { wrong: ["48%"] } }, seen = (w) => [{ item: item(6, { visual: { facts: ["Food 40%"], wrong: w } }) }];
  assert.equal(ask(wrong, { x: seen([{ quote: "rose to 48%", picture: "38%" }]) }).ok, true); assert.equal(ask(wrong, { x: seen([]) }).ok, false); assert.equal(ask({ visual: "p.png", expect: { no_wrong: true } }, { x: seen([{ quote: "a", picture: "b" }]) }).ok, false);
  assert.equal(ask({}, { x: [{ item: null, flags: ["unassessable"] }] }).ok, false, "no mark is not a pass"); assert.equal(ask({}, {}).ok, false); assert.equal(ask({}, { x: [{ item: item(6) }] }).ok, null);
});
