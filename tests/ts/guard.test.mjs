// Wrong passwords are counted before the password is looked at; right and unanswered ones are taken back (src/lib/auth/guard.ts, 0114).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as busy from "../../src/lib/auth/busy.ts";
const require = createRequire(import.meta.url), js = ts.transpileModule(readFileSync(new URL("../../src/lib/auth/guard.ts", import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", target: "ES2022" } }).outputText;
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
function world(start, ip = "203.0.113.7", jar = new Map()) {
  const calls = [], m = { exports: {} }, admin = { rpc: async (fn, a) => { calls.push([fn, a]); return fn === "login_attempt_start" ? start : { error: null }; } };
  const stubs = { "server-only": {}, "next/headers": { cookies: async () => ({ get: (k) => jar.has(k) ? { value: jar.get(k) } : undefined, set: (k, v) => jar.set(k, v) }), headers: async () => new Map(ip ? [["x-real-ip", ip]] : []) }, "@/lib/supabase/admin": { createAdminClient: () => admin }, "./busy.ts": { ...busy, patiently: (f) => f() } };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports); return { calls, jar, guarded: m.exports.guarded, remember: m.exports.remember };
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
const asked = (w) => w.calls.filter(([fn]) => fn === "login_attempt_start").map(([, a]) => a), ok = async () => ({ error: null }), wrong = async () => ({ error: { status: 400 } });
test("where somebody has logged in before, their mistakes are counted for that browser alone", async () => {
  const w = world({ data: "id", error: null }); await w.guarded("a@b.c", ok); await w.guarded("A@b.c", wrong); await w.guarded("x@b.c", wrong);
  const [first, again, other] = asked(w); assert.notEqual(again.p_account, first.p_account); assert.equal(again.p_client, null); assert.equal(typeof first.p_client, "string"); assert.equal(typeof other.p_client, "string");
  const elsewhere = world({ data: "id", error: null }); await elsewhere.guarded("a@b.c", ok); await elsewhere.guarded("a@b.c", wrong); assert.notEqual(asked(elsewhere)[1].p_account, again.p_account, "each browser counts for itself");
  assert.ok(!/a@b/.test([...w.jar.values()].join()), "the cookie names nobody");
});
test("a made-up, changed or borrowed cookie is nobody's", async () => {
  const w = world({ data: "id", error: null }); await w.guarded("a@b.c", ok); const [id, mark] = w.jar.get("jamy_known").split(".");
  for (const v of ["", ".", id, `${id}.`, `${crypto.randomUUID()}.${mark}`, `${id}.${"0".repeat(32)}`, `x.${mark}`]) { const u = world({ data: "id", error: null }, "203.0.113.7", new Map([["jamy_known", v]])); await u.guarded("a@b.c", wrong); assert.equal(typeof asked(u)[0].p_client, "string", v); }
  const u = world({ data: "id", error: null }, "203.0.113.7", new Map(w.jar)); await u.guarded("victim@b.c", wrong); assert.equal(typeof asked(u)[0].p_client, "string");
});
test("a wrong password is never remembered; six accounts at most, the last ones", async () => {
  const w = world({ data: "id", error: null }); await w.guarded("a@b.c", wrong); assert.equal(w.jar.size, 0);
  for (let i = 0; i < 9; i++) await w.guarded(`a${i}@b.c`, ok); assert.equal(w.jar.get("jamy_known").split(".").length, 7); w.calls.length = 0; await w.guarded("a8@b.c", wrong); await w.guarded("a0@b.c", wrong); assert.deepEqual(asked(w).map((a) => a.p_client === null), [true, false]);
});
test("no address known: the counter is still asked, with nothing in its place", async () => { const w = world({ data: "id", error: null }, null); await w.guarded("a@b.c", wrong); assert.equal(asked(w)[0].p_client, null); });
