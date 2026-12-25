// Subscription, onboarding and demo workspaces (0087): the notice, the links and the translations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { subscriptionNotice, STATE_LABEL } from "../../src/lib/subscription.ts";
import { ONBOARDING_STEPS } from "../../src/lib/onboarding.ts";
import { STAFF, canOpen } from "../../src/lib/auth/access.ts";
import { NAV } from "../../src/lib/auth/nav.ts";
import { centre } from "../../src/i18n/parts/centre.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const view = (state, days_left, demo = false) => ({ demo, state, days_left, period_end: "2027-01-31", grace_end: "2027-02-07" });

test("the banner: nothing without a subscription or far from its end, a warning in grace, clear words when it has ended", () => {
  assert.equal(subscriptionNotice(null), null);
  assert.equal(subscriptionNotice(view(null, null)), null);
  assert.equal(subscriptionNotice(view("active", 8)), null);
  assert.match(subscriptionNotice(view("active", 7)).text, /ends on/);
  assert.match(subscriptionNotice(view("trial", 0)).text, /trial/);
  assert.equal(subscriptionNotice(view("grace", -1)).tone, "amber");
  const e = subscriptionNotice(view("expired", -8));
  assert.equal(e.tone, "red");
  assert.match(e.text, /no data is deleted/);
  assert.match(subscriptionNotice(view(null, null, true)).text, /fictional/);
});

test("only the owner opens /subscription, and it is in the owner's menu", () => {
  assert.deepEqual(STAFF.filter((r) => canOpen(r, "/subscription")), ["owner"]);
  assert.ok(NAV.owner.sections.some((s) => s.items.some((i) => i.href === "/subscription")));
});

test("every onboarding step opens for the owner and the admin", () => {
  assert.equal(ONBOARDING_STEPS.length, 8);
  for (const s of ONBOARDING_STEPS) for (const r of ["owner", "admin"]) assert.ok(canOpen(r, s.href.split("?")[0]), `${r} ${s.href}`);
});

test("every text has Uzbek and Russian with the same placeholders, the database's refusals too", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(centre)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
  const sql = readFileSync(new URL("../../supabase/migrations/0087_subscription_onboarding_demo.sql", import.meta.url), "utf8");
  const refusals = [...sql.matchAll(/raise exception '((?:[^']|'')+)' using hint = 'subscription'/g)].map((m) => m[1].replaceAll("''", "'"));
  assert.ok(refusals.length >= 14);
  const shown = [...refusals, ...Object.values(STATE_LABEL), ...ONBOARDING_STEPS.map((s) => s.label),
    ...["trial", "active", "grace", "expired"].map((s) => subscriptionNotice(view(s, 0)).text), subscriptionNotice(view(null, null, true)).text];
  for (const k of shown) assert.ok(uz[k] && ru[k], k);
});
