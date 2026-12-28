// The three login portals: a door, never a permission.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterPortalLogin, isPortal, langOf, LOGIN_PATHS, loginFromCookie, portalCookie, portalLogin, portalOf, PORTALS, PORTAL_KEYS, withParams } from "../../src/lib/auth/portals.ts";
import { homePath } from "../../src/lib/auth/access.ts";
import { portals } from "../../src/i18n/parts/portals.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const ROLES = ["owner", "admin", "academic_manager", "mentor", "student", "parent"];
const w = (role, membershipId = role) => ({ role, membershipId });

test("every role has exactly one portal", () => {
  assert.deepEqual(PORTAL_KEYS.flatMap((k) => PORTALS[k].roles).sort(), [...ROLES].sort());
  assert.deepEqual(ROLES.map(portalOf), ["business", "business", "academic", "academic", "learn", "learn"]);
});

test("one role, each portal: in through its own, sent back with an explanation from the others", () => {
  for (const role of ROLES) for (const p of PORTAL_KEYS) {
    const go = afterPortalLogin([w(role)], null, p, "ru", "/");
    assert.deepEqual(go, p === portalOf(role) ? { to: homePath(role), activate: role } : { to: `/${p}/login?lang=ru` }, `${role} at ${p}`);
  }
});

test("several roles and centres: only their own memberships, the last used one if it belongs to the portal", () => {
  const all = [w("owner", "o"), w("mentor", "m1"), w("mentor", "m2"), w("parent", "p")];
  const at = (portal, preferred, next = "/") => afterPortalLogin(all, preferred, portal, "uz", next);
  assert.deepEqual(at("academic", "o"), { to: "/today", activate: "m1" });
  assert.deepEqual(at("academic", "m2"), { to: "/today", activate: "m2" });
  assert.deepEqual(at("business", "m2"), { to: "/dashboard", activate: "o" });
  assert.deepEqual(at("learn", "somebody-elses"), { to: "/parent", activate: "p" });
  assert.deepEqual(at("academic", null, "/attendance?x=1"), { to: "/attendance?x=1", activate: "m1" });
});

test("an invitation, Jamy's own area and an account without a centre are not stopped by a portal", () => {
  for (const next of ["/join?code=ABC", "/platform", "/platform/centres"]) assert.deepEqual(afterPortalLogin([w("student")], null, "business", "uz", next), { to: next });
  for (const next of ["/joiner", "/platforms"]) assert.equal(afterPortalLogin([w("student")], null, "business", "uz", next).to, "/business/login");
  assert.deepEqual(afterPortalLogin([], null, "learn", "uz", "/"), { to: "/" });
});

test("addresses and the cookie take nothing they do not know", () => {
  for (const v of ["", "platform", "constructor", "__proto__", "toString", "Business", null, ["learn"]]) assert.equal(isPortal(v), false, String(v));
  for (const v of [undefined, "", "evil.uz", "//evil.com", "constructor.en"]) assert.equal(loginFromCookie(v), "/login");
  assert.equal(loginFromCookie(portalCookie("learn", "ru")), "/learn/login?lang=ru"); assert.equal(loginFromCookie("learn.xx"), "/learn/login");
  assert.equal(langOf("xx"), "uz"); assert.equal(portalLogin("academic", "en", "/homework"), "/academic/login?lang=en&next=%2Fhomework");
  assert.equal(withParams("/signin", "uz"), "/signin");
});

test("only the login pages are open to visitors, /academic itself is not", () => {
  assert.deepEqual(LOGIN_PATHS, ["/login", "/signin", "/business/login", "/academic/login", "/learn/login"]);
  assert.match(read("src/proxy.ts"), /PUBLIC_PATHS = \[\.\.\.LOGIN_PATHS, "\/register"/);
});

test("every sentence of the portals has Uzbek and Russian with the same placeholders", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(portals)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
  const used = new Set();
  for (const f of ["src/components/auth/portal-login.tsx", "src/app/(auth)/signin/page.tsx", "src/app/(auth)/forgot-password/page.tsx", "src/app/(auth)/forgot-password/forgot-form.tsx", "src/app/(auth)/login/login-form.tsx"])
    for (const m of read(f).matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)) used.add(m[1]);
  for (const m of read("src/components/auth/portal-copy.ts").matchAll(/(?:title|text|who|whoInText|panel|panelText): "([^"]+)"/g)) used.add(m[1]);
  used.add(read("src/app/(auth)/forgot-password/forgot-form.tsx").match(/PHONE_ONLY = "(.+)"/)[1]);
  assert.ok(used.size > 30, `found ${used.size}`);
  assert.deepEqual([...used].filter((k) => !uz[k] || !ru[k]), []);
});
