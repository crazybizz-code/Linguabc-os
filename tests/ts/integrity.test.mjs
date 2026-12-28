// What 0095 needs from the app: every sentence translated, the pages using the same rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { integrity } from "../../src/i18n/parts/integrity.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { inGroupOn } from "../../src/lib/dates.ts";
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

test("the password link: code after the #, the page open to visitors, one answer for every wrong try", () => {
  assert.match(staff, /\/recover#\$\{/); assert.doesNotMatch(staff, /\/recover\?/);
  assert.match(read("src/proxy.ts"), /"\/recover"/);
  const body = auth.slice(auth.indexOf("export async function recoverWithCode"), auth.indexOf("export async function signOut"));
  assert.ok(body.indexOf("password.length < 8") < body.indexOf("claim_password_reset") && body.indexOf("claim_password_reset") < body.indexOf("updateUserById"), "checked before the link is used");
  assert.equal(body.match(/if \(!claim\)/g).length, 1);
});
