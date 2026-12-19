// The assessment dispatch route's own check. A Vercel protection-bypass header
// (protected staging, migration 0078) never replaces the Bearer dispatch secret.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dispatchAuthorized } from "../../src/lib/assessment/dispatch-auth.ts";

const SECRET = "d1spatch-d1spatch-d1spatch-d1spatch-0001";
const BYPASS = "VercelBypassVercelBypassVercel32";
const h = (o) => new Headers(o);

test("the Bearer dispatch secret is accepted, with or without the bypass header", () => {
  assert.equal(dispatchAuthorized(h({ authorization: `Bearer ${SECRET}` }), SECRET), true);
  assert.equal(dispatchAuthorized(h({ authorization: `Bearer ${SECRET}`, "x-vercel-protection-bypass": BYPASS }), SECRET), true);
});

test("the bypass header alone is refused", () => {
  assert.equal(dispatchAuthorized(h({ "x-vercel-protection-bypass": BYPASS }), SECRET), false);
  assert.equal(dispatchAuthorized(h({ "x-vercel-protection-bypass": SECRET }), SECRET), false);
  assert.equal(dispatchAuthorized(h({ authorization: `Bearer ${BYPASS}`, "x-vercel-protection-bypass": BYPASS }), SECRET), false);
});

test("wrong, missing or malformed secrets are refused", () => {
  assert.equal(dispatchAuthorized(h({}), SECRET), false);
  assert.equal(dispatchAuthorized(h({ authorization: SECRET }), SECRET), false);
  assert.equal(dispatchAuthorized(h({ authorization: `Bearer ${SECRET}x` }), SECRET), false);
  assert.equal(dispatchAuthorized(h({ authorization: `Basic ${SECRET}` }), SECRET), false);
});

test("the route refuses everything when its own secret is unset or short", () => {
  assert.equal(dispatchAuthorized(h({ authorization: "Bearer " }), undefined), false);
  assert.equal(dispatchAuthorized(h({ authorization: "Bearer short-secret-1234" }), "short-secret-1234"), false);
});

test("the route uses this check, and nothing in the app reads the bypass secret", () => {
  const route = readFileSync(join(import.meta.dirname, "../../src/app/api/assessments/dispatch/route.ts"), "utf8");
  assert.match(route, /if \(!dispatchAuthorized\(request\.headers, process\.env\.ASSESSMENT_DISPATCH_SECRET\)\)/);
  const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /protection-bypass|PROTECTION_BYPASS/i);
});
