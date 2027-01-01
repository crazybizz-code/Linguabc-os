// Wrong passwords are counted before the password is looked at; right and unanswered ones are taken back (src/lib/auth/guard.ts, 0114).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as busy from "../../src/lib/auth/busy.ts";
const require = createRequire(import.meta.url), js = ts.transpileModule(readFileSync(new URL("../../src/lib/auth/guard.ts", import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", target: "ES2022" } }).outputText;
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
function world(start, ip = "203.0.113.7") {
  const calls = [], m = { exports: {} }, admin = { rpc: async (fn, a) => { calls.push([fn, a]); return fn === "login_attempt_start" ? start : { error: null }; } };
  const stubs = { "server-only": {}, "next/headers": { headers: async () => new Map(ip ? [["x-real-ip", ip]] : []) }, "@/lib/supabase/admin": { createAdminClient: () => admin }, "./busy.ts": { ...busy, patiently: (f) => f() } };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports); return { calls, guarded: m.exports.guarded };
}
const ended = (w) => w.calls.filter(([fn]) => fn === "login_attempt_end").map(([, a]) => a.p_result);
test("refused: the password is not looked at", async () => {
  const w = world({ data: null, error: null }); let asked = 0; assert.equal(await w.guarded("a@b.c", async () => { asked++; return { error: null }; }), "tries"); assert.equal(asked, 0);
});
test("wrong stays counted, right and unanswered are taken back", async () => {
  for (const [error, want] of [[{ status: 400 }, []], [null, ["right"]], [{ status: 429 }, ["unchecked"]], [{ status: 503 }, ["unchecked"]], [{ message: "fetch failed" }, ["unchecked"]]]) {
    const w = world({ data: "id", error: null }); assert.equal((await w.guarded("a@b.c", async () => ({ error }))).error, error); assert.deepEqual(ended(w), want);
  }
});
test("no account, address or password is sent in the clear; spelling makes no second account", async () => {
  const w = world({ data: "id", error: null }), v = world({ data: "id", error: null }); await w.guarded(" A@B.c ", async () => ({ error: null })); await v.guarded("a@b.c", async () => ({ error: null }));
  assert.deepEqual(w.calls[0], v.calls[0]); const a = w.calls[0][1]; assert.match(a.p_account, /^[0-9a-f]{64}$/); assert.match(a.p_client, /^[0-9a-f]{64}$/); assert.ok(!/a@b|203\.0/.test(JSON.stringify(w.calls)));
});
test("without the counter (0114 not there yet) people still log in", async () => {
  const w = world({ data: null, error: { code: "PGRST202" } }), was = console.error; console.error = () => {}; try { assert.equal((await w.guarded("a@b.c", async () => ({ error: null }))).error, null); } finally { console.error = was; } assert.deepEqual(ended(w), []);
});
