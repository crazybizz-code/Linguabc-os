// Opening the app: only the sign-in service's own "no" may lead to the login page (src/lib/auth/session-check.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { answered, unreachable, unreachablePage } from "../../src/lib/auth/session-check.ts";

test("no answer is not a signed-out person; a refusal is", async () => {
  assert.equal(unreachable(new AuthRetryableFetchError("fetch failed", 0)), true);
  assert.equal(unreachable((await answered(new Promise(() => {}), 5)).error), true);
  for (const code of ["refresh_token_not_found", "refresh_token_already_used", "session_not_found"]) assert.equal(unreachable(new AuthApiError("no", 400, code)), false, code);
  assert.equal(unreachable(null), false);
  // one of too many at a moment: says nothing about the session (docs/STUDENT-LOGINS.md)
  assert.equal(unreachable(new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit")), true);
});
test("an answer in time is passed on as it is", async () => {
  const r = { data: { claims: { sub: "x" } }, error: null };
  assert.equal(await answered(Promise.resolve(r)), r);
});
test("the waiting page is an error page that is never stored and tries again", async () => {
  const r = unreachablePage();
  assert.equal(r.status, 503); assert.match(r.headers.get("cache-control"), /no-store/); assert.equal(r.headers.get("set-cookie"), null);
  assert.match(await r.text(), /http-equiv="refresh"/);
});
test("signing out ends this device only, unless all devices are asked for", () => {
  const src = readFileSync(new URL("../../src/app/(auth)/actions.ts", import.meta.url), "utf8");
  assert.match(src, /signOut\(\{ scope: form\?\.get\("everywhere"\) === "1" \? "global" : "local" \}\)/);
  assert.doesNotMatch(src, /auth\.signOut\(\)/);
});
