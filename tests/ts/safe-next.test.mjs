// Redirect targets after sign-in and email links stay on this site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "../../src/lib/safe-next.ts";

test("paths on this site are kept", () => {
  assert.equal(safeNext("/dashboard"), "/dashboard");
  assert.equal(safeNext("/students/123?tab=parent#x"), "/students/123?tab=parent#x");
  assert.equal(safeNext("/reset-password"), "/reset-password");
});

test("anything that could leave the site falls back", () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\\/evil.example",
    "/\tevil.example", "/\n/evil.example", "javascript:alert(1)", "evil.example", "", null, undefined, 42]) {
    assert.equal(safeNext(bad), "/", JSON.stringify(bad));
  }
  assert.equal(safeNext("//evil.example", "/reset-password"), "/reset-password");
});
