// Too many sign-ins at one moment (429): asked again, and never called a wrong password (src/lib/auth/busy.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isBusy, patiently } from "../../src/lib/auth/busy.ts";

const answers = (...list) => { let n = 0; return { call: async () => ({ error: list[Math.min(n++, list.length - 1)] }), count: () => n }; };
test("asks again only while it is too busy", async () => {
  const a = answers({ status: 429 }, { status: 429 }, null); assert.equal((await patiently(a.call, [1, 1, 1])).error, null); assert.equal(a.count(), 3);
  const wrong = answers({ status: 400 }); assert.equal((await patiently(wrong.call, [1, 1])).error.status, 400); assert.equal(wrong.count(), 1);
  const never = answers({ status: 429 }); assert.ok(isBusy((await patiently(never.call, [1, 1])).error)); assert.equal(never.count(), 3);
});
test("every sign-in and new password of our own pages goes through it", () => {
  for (const f of ["(auth)/actions.ts", "(staff)/actions.ts", "../lib/auth/recovery.ts"]) {
    const src = readFileSync(new URL(`../../src/app/${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/^.*auth\.(signInWithPassword|signUp|updateUser\(\{ password).*$/gm)) assert.match(m[0], /patiently\(/, m[0]);
  }
});
