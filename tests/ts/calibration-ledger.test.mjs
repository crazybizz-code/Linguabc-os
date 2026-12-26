// The calibration script spends real money from outside the app: every call
// must first be registered with the overall AI limit (0090). The real script
// runs here against a stand-in for the database and for OpenRouter.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let server, base, log, room;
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
      if (name === "completions") return res.end(JSON.stringify({ model: "m", choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 9, completion_tokens: 9, cost: 0.002 } }));
      res.end("null");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => { log = []; room = 99; });
const run = (env, args = ["--max-usd", "5"]) => new Promise((resolve) => {
  const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/assessment-calibration.mjs", "probes", "--out", join(tmpdir(), `probes-${process.pid}.json`), ...args],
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
