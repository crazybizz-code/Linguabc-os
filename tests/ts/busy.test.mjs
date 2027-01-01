// Too many sign-ins at one moment (429): asked again, and never called a wrong password (src/lib/auth/busy.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { BUSY, isBusy, LATER, patiently } from "../../src/lib/auth/busy.ts";

const answers = (...list) => { let n = 0; return { call: async () => ({ error: list[Math.min(n++, list.length - 1)] }), count: () => n }; };
test("asks again only while it is too busy", async () => {
  const a = answers({ status: 429 }, { status: 429 }, null); assert.equal((await patiently(a.call, [1, 1, 1])).error, null); assert.equal(a.count(), 3);
  const wrong = answers({ status: 400 }); assert.equal((await patiently(wrong.call, [1, 1])).error.status, 400); assert.equal(wrong.count(), 1);
  const never = answers({ status: 429 }); assert.ok(isBusy((await patiently(never.call, [1, 1])).error)); assert.equal(never.count(), 3);
});
test("every sign-in and new password of our own pages goes through it", () => {
  for (const f of ["(auth)/actions.ts", "(staff)/actions.ts", "../lib/auth/recovery.ts"]) {
    const src = readFileSync(new URL(`../../src/app/${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/^.*auth\.(signInWithPassword|signUp|updateUser\(\{ password).*$/gm)) assert.match(m[0], m[1] === "signInWithPassword" && !/phoneOnlyEmail/.test(m[0]) ? /guarded\(/ : /patiently\(/, m[0]);
  }
});
test("every answer of the portals' login form is on its list of texts, in Uzbek and Russian: what is missing there appears in English", () => {
  const read = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8"), src = read("app/(auth)/actions.ts"), at = src.indexOf("function signIn("), list = read("components/auth/portal-login.tsx");
  const body = src.slice(at, src.indexOf("\nexport async function", at)), named = { INVALID_LOGIN: "Invalid email/phone or password.", BUSY, LATER, TRIES: /TRIES = "([^"]+)"/.exec(read("lib/auth/guard.ts"))[1] };
  const said = [...body.matchAll(/error: (?:"([^"]+)"|(?:counted === "tries" \? )?([A-Z_]+))/g)].map((m) => m[1] ?? m[2]); assert.ok(said.length >= 4);
  for (const s of said) { const text = named[s] ?? s; assert.ok(list.includes(s) || list.includes(text), s); assert.ok(uz[text] && ru[text], text); }
});
