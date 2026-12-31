// What people read says Jamy: the old domain is on no page, receipt or email.
import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";

test("the old domain is not shown to anybody", () => {
  const root = new URL("../../", import.meta.url).pathname, files = globSync(["src/**/*.tsx", "src/i18n/**/*.ts", "supabase/email-templates/*.html"], { cwd: root });
  assert.ok(files.length > 100);
  // "@phone.linguabc.xyz" is the never-shown address inside a phone-only account
  assert.deepEqual(files.filter((f) => /linguabc\.xyz/i.test(readFileSync(root + f, "utf8").replaceAll("@phone.linguabc.xyz", ""))), []);
});
