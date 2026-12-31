// The invitation page: a dead link leaves nothing to press, and a signed-in person sees whose account would join.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { inviteProblem, NOTICES } from "../../src/lib/auth/notices.ts";
import * as forms from "../../src/lib/forms.ts";

const require = createRequire(import.meta.url);
const React = require("react"), { renderToStaticMarkup } = require("react-dom/server");

/** The real component, with the server action's answer given. */
function render(name, state, props) {
  const load = (file, stubs) => {
    const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", jsx: "react-jsx", target: "ES2022" } }).outputText;
    const m = { exports: {} };
    new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports);
    return m.exports;
  };
  const fields = load("../../src/components/auth/fields.tsx", {});
  const form = load("../../src/app/(auth)/join/join-form.tsx", {
    react: { ...React, useActionState: () => [state, "/act"] },
    "@/components/auth/fields": fields, "@/lib/forms": forms,
    "@/lib/auth/notices": { NOTICES },
    "../actions": { acceptInviteSignedIn: "/a", joinWithInvite: "/b", signOut: "/out" },
  });
  return renderToStaticMarkup(React.createElement(form[name], props));
}
const signedIn = { code: "0123456789AB", account: "owner@example.test", invited: "Aziz QA", role: "Student", has: false };
const fresh = { code: "0123456789AB", defaultName: "Aziz QA", defaultEmail: "" };

test("signed in: names the account and the invited person, and offers another account", () => {
  const html = render("AcceptSignedIn", undefined, signedIn);
  for (const s of ["owner@example.test", "Aziz QA", "Student", "Join with my current account", "Use another account"]) assert.ok(html.includes(s), s);
});

test("a dead invitation shows the reason and no button or form", () => {
  for (const [name, props] of [["AcceptSignedIn", signedIn], ["JoinForm", fresh]]) {
    const html = render(name, { error: NOTICES.badInvite, gone: true }, props);
    assert.ok(html.includes("no longer valid"), name);
    assert.ok(!/<button|<form|<input/.test(html), `${name} still has something to press`);
  }
});

test("another problem keeps the button, so the person can try again", () => {
  for (const [name, props] of [["AcceptSignedIn", signedIn], ["JoinForm", fresh]]) assert.match(render(name, { error: "Something went wrong. Try again." }, props), /<button/);
});

test("an account that has the role already: the invitation is still good, only another account can use it", () => {
  for (const [state, props] of [[undefined, { ...signedIn, has: true }], [inviteProblem('duplicate key value violates unique constraint "memberships_one_role_per_user"'), signedIn], [inviteProblem("sign in first"), signedIn]]) {
    const html = render("AcceptSignedIn", state, props);
    assert.match(html, /invitation is still good/); assert.ok(!html.includes("no longer valid")); assert.ok(!html.includes("Join with my current account"));
    assert.match(html, /<button[^>]*>Use another account/); assert.match(html, /name="invitation" value="0123456789AB"/);
  }
});

test("only the database's own answer about the code means the link is dead", () => {
  assert.deepEqual(inviteProblem("invalid or used invite code, or it has expired"), { error: NOTICES.badInvite, gone: true });
  assert.deepEqual(inviteProblem("only the owner can give an administrator an academic role"), { error: NOTICES.askOwner });
  assert.equal(inviteProblem("fetch failed").gone, undefined);
});
