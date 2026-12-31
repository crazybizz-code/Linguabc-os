// Every link that brings a person back to the app, on STAGING's own address: sign-up confirmation, password recovery, callbacks,
// what Supabase Auth allows as a target, and the old address, which the database and Telegram may still call. No email is sent
// and no AI is called: the links come from the admin API. It makes two qa.domain.* accounts and deletes them again.
//   export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… SUPABASE_SECRET_KEY=…   (staging's)
//   QA_BASE=https://staging.jamy.space node --no-warnings tests/e2e/domain-qa.mjs        (staging: needs a go-ahead, it writes)
// Invitations are in staging-qa.mjs; the recovery link in Telegram needs a real phone (docs/RELEASE-JANUARY-4.md, C8).
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", OLD = "https://linguabc-os-staging.vercel.app";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const staging = BASE === "https://staging.jamy.space" && API === "https://lgpxwpbaygwlaakajofb.supabase.co";
if (!(LOCAL.test(BASE) && LOCAL.test(API)) && !staging) throw new Error("the local stack or staging only, app and database of the same one");
if (!KEY || !SECRET) throw new Error("set the three Supabase variables");
const RUN = String(Date.now()).slice(-7), PASS = `Qa-${crypto.randomUUID()}`, NEW = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } };
const service = createClient(API, SECRET, opts), mail = (who) => `qa.domain.${RUN}.${who}@linguabc.test`, made = [];
let bad = 0, n = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 400)}`); } }
const same = (a, b, what) => { if (a !== b) throw new Error(`${what}: ${a}, expected ${b}`); };
const link = async (p) => { const { data, error } = await service.auth.admin.generateLink(p); if (error) throw new Error(error.message); if (!made.includes(data.user.id)) made.push(data.user.id); return data.properties; };
const browser = await chromium.launch(), phone = async () => { const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(20000); return p; };
const at = (p) => new URL(p.url()), landed = (p, path) => p.waitForURL((u) => u.pathname === path, { timeout: 30000 });
// the emailed link opens a page with one button, so that a mail scanner can't use the link up
const openLink = async (p, hash, type, next) => { await p.goto(confirm(hash, type, next)); same(at(p).pathname, "/auth/confirm", "the link opens"); await p.locator('main button[type="submit"], form button[type="submit"]').first().click(); await p.waitForURL((u) => u.pathname !== "/auth/confirm", { timeout: 30000 }); };
const confirm = (hash, type, next) => `${BASE}/auth/confirm?token_hash=${hash}&type=${type}&next=${encodeURIComponent(next)}`;   // as in supabase/email-templates

await step("the public pages answer on this address and never name the old one", async () => {
  for (const path of ["/", "/login", "/learn", "/academic", "/business", "/register", "/forgot-password", "/recover"]) {
    const r = await fetch(BASE + path); same(r.status, 200, path); same(new URL(r.url).origin, BASE, path); if (staging && (await r.text()).includes(new URL(OLD).host)) throw new Error(`${path} names the old address`);
  }
});
if (staging) {
  await step("http goes to https on the same address", async () => { const r = await fetch(BASE.replace("https", "http"), { redirect: "manual" }); if (![301, 302, 307, 308].includes(r.status)) throw new Error(`answers ${r.status}`); same(new URL(r.headers.get("location")).origin, BASE, "leads to"); });
  await step("the old address still answers itself: the database's own calls go there and do not follow a redirect", async () => { same((await fetch(`${OLD}/login`, { redirect: "manual" })).status, 200, "the old address"); });
}
await step("the closed doors are closed here too: Telegram's and the marking queue's address without the secret", async () => {
  for (const base of staging ? [BASE, OLD] : [BASE]) for (const path of ["/api/telegram/webhook", "/api/assessments/dispatch"]) same((await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401, base + path);
});
const signup = await link({ type: "signup", email: mail("new"), password: PASS });
await step("Supabase Auth: the Site URL is this address (the emails are built with it)", async () => same(new URL(new URL(signup.action_link).searchParams.get("redirect_to")).origin, BASE, "Site URL"));
await step("Supabase Auth: the callbacks of this address are allowed, a stranger's is not", async () => {
  const to = async (redirectTo) => { const r = await fetch((await link({ type: "recovery", email: mail("known"), options: { redirectTo } })).action_link, { redirect: "manual" }); return new URL(r.headers.get("location")); };
  { const { data, error } = await service.auth.admin.createUser({ email: mail("known"), password: PASS, email_confirm: true, user_metadata: { full_name: "QA Domain" } }); if (error) throw new Error(error.message); made.push(data.user.id); }
  for (const next of ["/", "/reset-password"]) { const u = await to(`${BASE}/auth/callback?next=${encodeURIComponent(next)}`); same(u.origin + u.pathname, `${BASE}/auth/callback`, "goes to"); same(u.searchParams.get("next"), next, "next"); }
  same((await to("https://example.com/steal")).origin, BASE, "a foreign address goes to");
});
await step("sign-up: the confirmation link signs the new person in, here", async () => {
  const p = await phone(); await openLink(p, signup.hashed_token, "email", "/"); same(at(p).origin, BASE, "lands on"); if (/login/.test(p.url())) throw new Error(`lands on ${at(p).pathname}${at(p).search}`);
  const c = (await p.context().cookies()).filter((x) => /^sb-/.test(x.name)); if (!c.length) throw new Error("no session"); if (c.some((x) => x.domain !== new URL(BASE).hostname)) throw new Error("the session's cookie is not for this address alone");
});
let used;
await step("recovery: the link opens the new-password page here, the new password works, the old one does not", async () => {
  used = (await link({ type: "recovery", email: mail("known") })).hashed_token; const p = await phone(); await openLink(p, used, "recovery", "/reset-password"); await landed(p, "/reset-password"); same(at(p).origin, BASE, "lands on");
  await p.fill('[name="password"]', NEW); await p.fill('[name="confirm"]', NEW); await p.locator('button[type="submit"]').click(); await p.waitForURL((u) => u.pathname !== "/reset-password", { timeout: 30000 }); same(at(p).origin, BASE, "goes on to");
  const c = createClient(API, KEY, opts), signIn = async (password) => !(await c.auth.signInWithPassword({ email: mail("known"), password })).error; same(await signIn(NEW), true, "the new password"); same(await signIn(PASS), false, "the old password");
});
await step("a link used twice, a wrong code and a foreign target all end on this address", async () => {
  const p = await phone(); await openLink(p, used, "recovery", "/reset-password"); await landed(p, "/forgot-password"); same(at(p).origin, BASE, "a used link"); same(at(p).searchParams.get("expired"), "1", "a used link says so");
  await p.goto(`${BASE}/auth/callback?code=wrong&next=/`); await landed(p, "/login"); same(at(p).origin, BASE, "a wrong code"); await p.goto(`${BASE}/auth/callback`); await landed(p, "/login"); same(at(p).origin, BASE, "no code");
  const evil = (await link({ type: "recovery", email: mail("known") })).hashed_token; await openLink(p, evil, "recovery", "https://example.com/"); same(at(p).origin, BASE, "a foreign next");
});
await step("signed out: a page inside asks for the login here and comes back", async () => {
  const p = await phone(); await p.goto(`${BASE}/student/homework`); await landed(p, "/login"); same(at(p).origin, BASE, "asks on"); same(at(p).searchParams.get("next"), "/student/homework", "and remembers");
});
await browser.close(); for (const id of made) await service.auth.admin.deleteUser(id);
console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`); process.exit(bad ? 1 : 0);
