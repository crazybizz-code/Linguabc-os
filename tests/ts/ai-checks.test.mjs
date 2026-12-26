// The paid checks of drafts, worksheets and follow-ups, and the cost
// calculator that reads what they measured. Stand-in servers only.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let server, base, log, room, dir, busy;
before(async () => {
  server = createServer((req, res) => {
    if (answerZdr(req, res)) return;
    let b = ""; req.on("data", (c) => { b += c; });
    req.on("end", () => {
      const name = req.url.split("/").pop(), body = JSON.parse(b || "{}"); log.push({ name, body }); res.setHeader("content-type", "application/json");
      if (name === "claim_calibration_ai") { if (room-- > 0) return res.end(String(log.length)); res.statusCode = 400; return res.end('{"message":"the limit is reached"}'); }
      if (name !== "completions") return res.end("null");
      if (busy) { busy = false; res.statusCode = 429; return res.end("{}"); }
      const follow = body.response_format.json_schema.schema.properties.question;
      res.end(JSON.stringify({ model: body.model, choices: [{ message: { content: JSON.stringify(follow ? { question: "What do you like to cook most?" } : { title: "T", questions: [{ type: "open", prompt: "Write.", key: "" }] }) } }],
        usage: { prompt_tokens: 700, completion_tokens: 900, cost: 0.004, completion_tokens_details: { reasoning_tokens: 300 }, prompt_tokens_details: { audio_tokens: follow ? 40 : 0 } } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`; dir = mkdtempSync(join(tmpdir(), "checks-"));
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { log = []; room = 99; busy = false; });
const node = (args, env = {}) => new Promise((resolve) => {
  const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", ...args], { cwd: ROOT, env: { PATH: process.env.PATH, OPENROUTER_BASE_URL: base, OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed", NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "s", ...env } });
  let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("close", (code) => resolve({ code, out }));
});
const checks = (args, env) => node(["scripts/ai-checks.mjs", ...args], env);
const sent = () => log.filter((l) => l.name === "completions").length, read = (f) => JSON.parse(readFileSync(f, "utf8"));

test("without a limit, a database, or on production nothing is sent", async () => {
  const r = await Promise.all([checks(["drafts"]), checks(["drafts", "--max-usd", "1", "--out", join(dir, "n.json")], { NEXT_PUBLIC_SUPABASE_URL: "" }), checks(["drafts", "--max-usd", "1", "--out", join(dir, "n.json")], { NEXT_PUBLIC_APP_STAGE: "production" })]);
  assert.deepEqual(r.map((x) => x.code), [2, 2, 2]); assert.match(r[2].out, /never runs against production/); assert.equal(log.length, 0);
});

test("drafts and worksheets: registered first, every number kept, one refusal counted as sent twice", async () => {
  const out = join(dir, "drafts.json"); busy = true; const r = await checks(["drafts", "--n", "2", "--max-usd", "1", "--out", out]); assert.equal(r.code, 0, r.out);
  assert.equal(sent(), 3); assert.equal(log[0].name, "claim_calibration_ai");
  const [a, b] = read(out).rows; assert.deepEqual([a.usage[0].tries, b.usage[0].tries], [2, 1]); assert.deepEqual([a.work, a.usage[0].prompt, a.usage[0].completion, a.usage[0].reasoning, a.usage[0].cost], ["draft", 700, 900, 300, 0.004]); assert.equal(a.result.questions.length, 1);
  assert.equal(log.at(-1).body.p_reasoning, 300);
  mkdirSync(join(dir, "ws")); writeFileSync(join(dir, "ws/a.txt"), "1. The cat ___ (sit) on the mat."); const w = join(dir, "ws.json"); assert.equal((await checks(["worksheets", "--dir", join(dir, "ws"), "--max-usd", "1", "--out", w])).code, 0); assert.equal(read(w).rows[0].work, "extract");
  log = []; room = 1; assert.match((await checks(["drafts", "--n", "5", "--max-usd", "1", "--out", join(dir, "x.json")])).out, /the limit is reached/); assert.equal(sent(), 1);
});

test("follow-ups: a WAV copy is heard, its length is kept, and marking privacy applies", async () => {
  mkdirSync(join(dir, "staff")); cpSync(join(ROOT, "tests/ts/fixtures/audio/chrome.webm"), join(dir, "staff/Do you like cooking.webm"));
  const out = join(dir, "f.json"), args = ["followups", "--dir", join(dir, "staff"), "--model", "mimo", "--max-usd", "1"]; const r = await checks([...args, "--out", out]); assert.equal(r.code, 0, r.out);
  const row = read(out).rows[0]; assert.ok(row.usage[0].seconds > 0); assert.equal(row.result.asked, "What do you like to cook most?");
  assert.equal(log.find((l) => l.name === "completions").body.messages.at(-1).content.at(-1).input_audio.format, "wav"); assert.ok(log[0].body.p_max_audio > 0);
  log = []; await checks([...args, "--out", join(dir, "g.json")], { AI_STUDENT_PRIVACY: "" }); assert.equal(sent(), 0, "privacy is not confirmed");
});

test("the calculator: estimates are marked, ten measured calls correct them, a stand-in's never count", async () => {
  const pick = (out, name) => out.split("\n").find((l) => l.includes(name)); const plain = await node(["scripts/ai-budget.mjs"]); assert.equal(plain.code, 0, plain.out); assert.match(pick(plain.out, "Writing task"), /^\| ~/);
  const file = join(dir, "m.json"), rows = (model, n) => ({ rows: Array.from({ length: n }, () => ({ task: "writing_t2", usage: [{ model, prompt: 2300, completion: 600, reasoning: 100, audio: 0, cost: 0.02, ms: 9000, tries: 1 }] })) });
  const all = ["openai/gpt-6.1-terra", "openai/gpt-6.1-sol", "mistralai/mistral-large-4-0", "anthropic/claude-opus-5.5"].flatMap((m) => rows(m, 10).rows); writeFileSync(file, JSON.stringify({ rows: all }));
  const m = await node(["scripts/ai-budget.mjs", "--measured", file]); assert.equal(pick(m.out, "Writing task"), "| Writing task | $0.0200 | $0.0200 | $0.0200 | $0.0200 |"); assert.match(pick(m.out, "| essay | openai/gpt-6.1-terra"), /\| 10 \| 0 \| 0 \| 2300 \| 600 \| 100 \|/); assert.match(pick(m.out, "Written homework"), /~/);
  writeFileSync(file, JSON.stringify(rows("openai/gpt-6.1-terra", 9))); assert.match((await node(["scripts/ai-budget.mjs", "--measured", file])).out, /fewer than 10 calls/);
  writeFileSync(file, JSON.stringify(rows("fake/m", 20))); assert.equal(pick((await node(["scripts/ai-budget.mjs", "--measured", file])).out, "Writing task"), pick(plain.out, "Writing task"));
});
