// What the payroll page says about an automatic adjustment (0096).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { latePay } from "../../src/i18n/parts/late-pay.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { explainLate } from "../../src/lib/payroll.ts";
import { publicDbError } from "../../src/lib/db-error.ts";

const t = (k, v = {}) => { assert.ok(latePay[k], k); return k.replace(/\{(\w+)\}/g, (_, n) => v[n]); };
const say = (a) => explainLate({ id: "1", amount: 1, reason: "r", created_at: "", ...a }, t, (d) => `<${d}>`, (m) => `[${m}]`);

test("the lesson's own date, the group, the month it belongs to and why", () => {
  const late = { late_month: "2026-11-01", late_days: ["2026-11-14"], late_group: "G" };
  assert.deepEqual(say({ ...late, late_cause: "marked" }), { title: "Lesson of <2026-11-14> · G", why: "Attendance was marked after the payroll for [2026-11-01] was approved." });
  assert.match(say({ ...late, late_cause: "corrected" }).why, /corrected after/);
  assert.match(say({ ...late, late_cause: "undone" }).why, /taken back after/);
  assert.equal(say({ ...late, late_days: ["2026-11-14", "2026-11-16"], late_cause: "marked" }).title, "Lessons of <2026-11-14>, <2026-11-16> · G");
});

test("a bonus a person added, and a database before 0096, stay as they were", () => {
  assert.equal(say({}), null);
  assert.equal(say({ late_month: null, late_days: null, late_cause: null }), null);
});

test("Uzbek and Russian for every sentence, the refusal included", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(latePay)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
  const sql = readFileSync(new URL("../../supabase/migrations/0096_late_pay.sql", import.meta.url), "utf8");
  const shown = [...sql.matchAll(/raise exception '((?:[^']|'')+)'/g)].map((m) => m[1].replaceAll("''", "'")).filter((s) => /^[A-Z]/.test(s));
  assert.equal(shown.length, 1);
  for (const k of shown) { assert.equal(publicDbError(k), k); assert.ok(uz[k] && ru[k], k); }
});
