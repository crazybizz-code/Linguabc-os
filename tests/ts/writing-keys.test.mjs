// The free check of the two OpenRouter keys (scripts/writing-validation/keys.mjs)
// with a stand-in for OpenRouter: as agreed, or not.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../.."), MODEL = "openai/gpt-6.1-terra";
const zdr = { anthropic: true, google: true, openai: true, other: true, xai: true };
const policy = { zdr_required: zdr, paid_model_training_disabled: true, free_model_training_disabled: true };

test("as agreed, or not; no key is printed and no prompt is sent", async (t) => {
  let over = {}, models = [{ id: MODEL }];
  const urls = [];
  const server = createServer((q, a) => {
    urls.push(`${q.method} ${q.url}`);
    const limit = q.headers.authorization.endsWith("secret-w") ? 1.5 : 0.5;
    const data = q.url.endsWith("/key") ? { label: "sk-or-v1-abc...123", limit, limit_remaining: limit, limit_reset: null, usage: 0, data_policy: policy, ...over } : models;
    a.setHeader("content-type", "application/json");
    a.end(JSON.stringify({ data }));
  });
  await new Promise((r) => { server.listen(0, "127.0.0.1", r); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const check = (env = {}) => new Promise((done) => {
    const p = spawn(process.execPath, [join(ROOT, "scripts/writing-validation/keys.mjs")], { env: { PATH: process.env.PATH, OPENROUTER_BASE_URL: base, AI_WRITING_EXAM_OPENROUTER_API_KEY: "secret-w", AI_HOMEWORK_MARKING_OPENROUTER_API_KEY: "secret-h", ...env } });
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
    p.on("close", (code) => done({ code, out }));
  });
  const good = await check();
  assert.equal(good.code, 0, good.out);
  assert.ok(!good.out.includes("secret"));
  assert.ok(urls.length === 4 && urls.every((u) => u.startsWith("GET ")));
  for (const wrong of [{ limit: null }, { limit: 3 }, { limit_reset: "monthly" }, { usage: 0.2 }, { data_policy: null }, { data_policy: { ...policy, zdr_required: { ...zdr, openai: false } } }]) {
    over = wrong;
    assert.equal((await check()).code, 1, JSON.stringify(wrong));
  }
  over = {};
  assert.equal((await check({ AI_HOMEWORK_MARKING_OPENROUTER_API_KEY: "secret-w" })).code, 1, "one key twice");
  models = [];
  assert.equal((await check()).code, 1, "the model is closed to the key");
});
