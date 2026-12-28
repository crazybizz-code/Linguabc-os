// What 0095 needs from the app: every sentence translated, the pages using the same rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { integrity } from "../../src/i18n/parts/integrity.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { inGroupOn } from "../../src/lib/dates.ts";
import { handleUpdate } from "../../src/lib/telegram/bot.ts";
import { publicDbError } from "../../src/lib/db-error.ts";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const staff = read("src/app/(staff)/actions.ts"), auth = read("src/app/(auth)/actions.ts");

test("every sentence 0095 shows a person has Uzbek and Russian, and reaches them", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(integrity)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
  const sql = read("supabase/migrations/0095_crm_integrity.sql"), keys = new Set();
  for (const m of sql.matchAll(/(?:raise exception|then) '((?:[^'%]|'')+)'/g)) if (/^[A-Z]/.test(m[1])) keys.add(m[1].replaceAll("''", "'"));
  assert.ok(keys.size >= 9, `found ${keys.size}`);
  for (const k of keys) assert.equal(publicDbError(k), k);
  for (const m of read("src/app/(staff)/students/[id]/reset-password.tsx").matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)) keys.add(m[1]);
  assert.deepEqual([...keys].filter((k) => !uz[k] || !ru[k]), []);
});

test("the day rule of the attendance pages: first and last day included", () => {
  const e = (start_date, end_date, status) => ({ start_date, end_date, status });
  for (const [enrolment, day, want] of [
    [e("2026-12-05", null, "active"), "2026-12-04", false], [e("2026-12-05", null, "active"), "2026-12-05", true],
    [e("2026-12-05", "2026-12-15", "dropped"), "2026-12-15", true], [e("2026-12-05", "2026-12-15", "dropped"), "2026-12-16", false],
    [e("2026-12-05", "2026-12-15", "paused"), "2026-12-10", true], [e("2026-12-05", null, "dropped"), "2026-12-10", false],
  ]) assert.equal(inGroupOn(enrolment, day), want, JSON.stringify([enrolment, day]));
});

test("the payment page has no date to send: the database stamps the moment", () => {
  const body = staff.slice(staff.indexOf("export async function recordPayment"), staff.indexOf("export async function refundPayment"));
  assert.ok(body.includes('rpc("record_payment"') && !/paid_at/.test(body));
});

test("0097: the link goes from the server to Telegram only; the bot takes a student's link apart from a parent's", async () => {
  const start = staff.slice(staff.indexOf("export async function startPasswordReset"), staff.indexOf("export async function inviteParentLogin"));
  assert.ok(start.indexOf("recoveryReady") < start.indexOf('rpc("start_password_reset"') && start.indexOf('rpc("start_password_reset"') < start.indexOf("sendRecoveryLink(reset)"), "fails closed before anything is made");
  assert.doesNotMatch(start, /link:|\.code\b(?! !==)|console/);
  const lib = read("src/lib/auth/recovery.ts");
  assert.match(lib, /\/recover#\$\{/); assert.doesNotMatch(staff + auth + lib, /\/recover\?/);
  for (const m of lib.matchAll(/console\.\w+\((.*?)\);/g)) assert.match(m[1], /^"[^"]*"(, sent\.status)?$/, "fixed texts in the log");
  const connect = read("src/app/(portal)/actions.ts"), c = connect.slice(connect.indexOf("export async function connectRecovery"), connect.indexOf("export async function saveHomework"));
  assert.ok(c.indexOf("isPasswordOf") > 0 && c.indexOf("isPasswordOf") < c.indexOf('"start_recovery_connect"'), "the password first");
  const sql = read("supabase/migrations/0097_recovery_hardening.sql");
  for (const m of sql.matchAll(/raise exception '([A-Z](?:[^'%]|'')+)'/g)) { const k = m[1].replaceAll("''", "'"); assert.ok(uz[k] && ru[k], k); assert.equal(publicDbError(k), k); }

  const calls = [], sent = [], token = "recovery-" + "a".repeat(32);
  const deps = (ok, error = null) => ({ rpc: async (fn, a) => { calls.push([fn, a]); return fn === "finish_recovery_connect" ? { data: ok, error } : { data: null, error: null }; }, send: async (m, b) => { sent.push(b.text); return { ok: true, status: 200 }; } });
  const msg = (chat) => ({ update_id: 1, message: { message_id: 1, from: { id: 5, username: "u" }, chat, text: `/start ${token}` } });
  await handleUpdate(msg({ id: 5, type: "private" }), deps(true));
  assert.deepEqual(calls.find(([f]) => f === "finish_recovery_connect")[1], { p_token: token, p_tg_user: 5, p_chat: 5, p_username: "u" });
  assert.ok(!calls.some(([f]) => f === "tg_redeem_link") && sent.length === 1 && sent[0].startsWith("✅"));
  await handleUpdate(msg({ id: 5, type: "private" }), deps(false)); assert.ok(sent[1].startsWith("⚠️"));
  const before = calls.length; await handleUpdate(msg({ id: -7, type: "group" }), deps(true)); assert.equal(calls.length, before, "never in a group");
  await assert.rejects(handleUpdate(msg({ id: 5, type: "private" }), deps(false, { message: token })), (e) => !e.message.includes(token));
});

test("the password link: code after the #, the page open to visitors, one answer for every wrong try", () => {
  assert.match(read("src/proxy.ts"), /"\/recover"/);
  const body = auth.slice(auth.indexOf("export async function recoverWithCode"), auth.indexOf("export async function signOut"));
  assert.ok(body.indexOf("password.length < 8") < body.indexOf("claim_password_reset") && body.indexOf("claim_password_reset") < body.indexOf("updateUserById"), "checked before the link is used");
  assert.equal(body.match(/if \(!claim\)/g).length, 1);
});
