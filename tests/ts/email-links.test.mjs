// The links in our emails: they open in any browser, opening one uses nothing up, and a dead one says so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as safe from "../../src/lib/safe-next.ts";
import { NOTICES } from "../../src/lib/auth/notices.ts";
import * as forms from "../../src/lib/forms.ts";

const require = createRequire(import.meta.url);
const React = require("react"), { renderToStaticMarkup } = require("react-dom/server");
const path = (f) => new URL(`../../${f}`, import.meta.url), text = (f) => readFileSync(path(f), "utf8");
class Moved extends Error { constructor(to) { super(to); this.to = to; } }
const redirect = (to) => { throw new Moved(to); };
const movedTo = async (run) => { try { await run(); } catch (e) { if (e instanceof Moved) return e.to; throw e; } assert.fail("stayed"); };
function load(file, stubs = {}) {
  const js = ts.transpileModule(text(file), { compilerOptions: { module: "CommonJS", jsx: "react-jsx", target: "ES2022", esModuleInterop: true } }).outputText, m = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports);
  return m.exports;
}
const links = load("src/lib/auth/email-links.ts", { "@/lib/safe-next": safe });
const fields = load("src/components/auth/fields.tsx"), shell = load("src/components/auth/auth-shell.tsx");
const user = { id: "u1" }, form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

function confirm(answer, onboarding = null) {
  const calls = [];
  const { openEmailLink } = load("src/app/auth/confirm/actions.ts", {
    "next/navigation": { redirect }, "@/lib/auth/email-links": links,
    "@/lib/auth/workspace": { finishOnboarding: async () => { calls.push("onboarding"); return onboarding; } },
    "@/lib/supabase/server": { createClient: async () => ({ auth: { verifyOtp: async (v) => { calls.push(v); return answer; } } }) },
  });
  return { calls, press: (o) => movedTo(() => openEmailLink(form(o))) };
}
const recovery = { token_hash: "pkce_abc", type: "recovery", next: "/reset-password" };

test("every template links to our own page with the token, never to Supabase's one-browser link", () => {
  const files = readdirSync(path("supabase/email-templates")).filter((f) => f.endsWith(".html"));
  assert.equal(files.length, 3);
  for (const f of files) {
    const html = text(`supabase/email-templates/${f}`);
    assert.match(html, /href="\{\{ \.SiteURL \}\}\/auth\/confirm\?token_hash=\{\{ \.TokenHash \}\}&type=\w+/, f); assert.ok(!html.includes("ConfirmationURL"), f);
  }
});

test("opening the page uses nothing up: it only shows a button, and the token goes to no other site", async () => {
  assert.ok(!existsSync(path("src/app/auth/confirm/route.ts")), "a GET handler would use the link up when a mail program checks it");
  const page = load("src/app/auth/confirm/page.tsx", {
    "next/navigation": { redirect }, "@/lib/auth/email-links": links, "@/components/auth/fields": fields, "@/lib/forms": forms, "@/components/auth/auth-shell": shell,
    "./actions": { openEmailLink: "/act" },
    "@/lib/supabase/server": { createClient: () => assert.fail("the page must not talk to Auth") },
  });
  const html = renderToStaticMarkup(await page.default({ searchParams: Promise.resolve({ token_hash: "pkce_abc", type: "recovery" }) }));
  assert.match(html, /Reset your password/); assert.match(html, /name="token_hash" value="pkce_abc"/); assert.match(html, /name="next" value="\/reset-password"/); assert.match(html, /<button type="submit"/);
  assert.equal(page.metadata.referrer, "no-referrer");
  assert.equal(await movedTo(() => page.default({ searchParams: Promise.resolve({ type: "recovery" }) })), "/forgot-password?expired=1");
  assert.equal(await movedTo(() => page.default({ searchParams: Promise.resolve({ token_hash: "x", type: "made_up" }) })), "/login?expired=1");
});

test("the button: Auth checks the token, then the new-password page", async () => {
  const c = confirm({ data: { user }, error: null });
  assert.equal(await c.press(recovery), "/reset-password"); assert.deepEqual(c.calls, [{ token_hash: "pkce_abc", type: "recovery" }]);
  const other = confirm({ data: { user }, error: null });
  assert.equal(await other.press({ ...recovery, next: "https://evil.example/x" }), "/");
  const signup = confirm({ data: { user }, error: null }, "notice text");
  assert.equal(await signup.press({ token_hash: "t", type: "email", next: "/" }), "/?notice=notice%20text"); assert.ok(signup.calls.includes("onboarding"));
});

test("a refused token gives no way in and says why; no answer from Auth keeps the link", async () => {
  const dead = confirm({ data: { user: null }, error: { status: 403, code: "otp_expired" } });
  assert.equal(await dead.press(recovery), "/forgot-password?expired=1"); assert.equal(await dead.press({ ...recovery, type: "email" }), "/login?expired=1");
  assert.equal(await confirm({ data: { user: null }, error: null }).press(recovery), "/forgot-password?expired=1");
  for (const status of [0, undefined, 503]) assert.match(await confirm({ data: { user: null }, error: { status } }).press(recovery), /^\/auth\/confirm\?token_hash=pkce_abc&type=recovery.*again=1$/);
});

test("Supabase's default link in another browser, or a second time: explained, not a bare login form", async () => {
  const go = async (query, error) => {
    const { GET } = load("src/app/auth/callback/route.ts", {
      "next/server": { NextResponse: { redirect: (u) => u.pathname + u.search } }, "@/lib/safe-next": safe, "@/lib/auth/email-links": links, "@/lib/auth/workspace": { finishOnboarding: async () => null },
      "@/lib/supabase/server": { createClient: async () => ({ auth: { exchangeCodeForSession: async () => ({ data: { user: error ? null : user }, error }) } }) },
    });
    return GET({ nextUrl: new URL(`https://jamy.test/auth/callback?${query}`) });
  };
  const reset = "next=%2Freset-password";
  assert.equal(await go(`${reset}&code=1`, { code: "pkce_code_verifier_not_found" }), "/forgot-password?expired=1");
  assert.equal(await go(`${reset}&error=access_denied&error_code=otp_expired`), "/forgot-password?expired=1");
  assert.equal(await go("next=%2F&code=1", { code: "x" }), "/login?expired=1"); assert.equal(await go(`${reset}&code=1`, null), "/reset-password");
  const { ForgotForm } = load("src/app/(auth)/forgot-password/forgot-form.tsx", { react: { ...React, useActionState: () => [undefined, "/act"] }, "@/components/auth/fields": fields, "@/lib/forms": forms, "../actions": {} });
  const html = renderToStaticMarkup(React.createElement(ForgotForm, { labels: {}, notice: NOTICES.deadResetLink }));
  assert.match(html, /role="alert"/); assert.match(html, /Send reset link/);
});
