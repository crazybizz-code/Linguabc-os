// What 0095 and 0097 change in the pages, in a real browser: a student who
// joined with a phone only connects Telegram, forgets the password and gets
// back in with a link sent there; the administrator who started it can't use
// it; every older session and access token is dead at once; the attendance
// page after a student left. Telegram is a stand-in on :8081 (in this script).
// Local stack only (tests/e2e/local-stack.sh, the app on :3100). No AI.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/recovery-qa.mjs
import { createRequire } from "node:module";
import http from "node:http";
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { centreDay } from "./dates.mjs";
import { sql } from "./target.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x)) throw new Error("local stack only");
const OUT = process.env.QA_OUT ?? "/tmp/recovery-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } };
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, opts), P = {};
const must = async (q, what) => { const r = await q; if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const T = (en) => new RegExp([en, uz[en]].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+")).join("|"));
// the stand-in for api.telegram.org: keeps what the bot sends, and can refuse
const tg = { sent: [], refuse: false };
http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
  const send = /sendMessage$/.test(req.url), ok = !(send && tg.refuse); if (send && ok) tg.sent.push(JSON.parse(b));
  res.writeHead(ok ? 200 : 403, { "content-type": "application/json" }); res.end(JSON.stringify(ok ? { ok, result: /getMe$/.test(req.url) ? { id: 1, is_bot: true, username: process.env.TELEGRAM_BOT_USERNAME } : { message_id: 1 } } : { ok, description: "Forbidden: bot was blocked by the user" })); }); }).listen(8081, "127.0.0.1");
// The app keeps a failed check of the bot for 30 seconds (lib/telegram/server.ts). Another suite may have
// caused one just before this stand-in started, so wait it out: the result must not depend on the order.
await new Promise((r) => setTimeout(r, 31_000));
let update = Number(String(Date.now()).slice(-9)) * 10;
const says = async (from, text) => { const r = await fetch(`${BASE}/api/telegram/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": process.env.TELEGRAM_WEBHOOK_SECRET }, body: JSON.stringify({ update_id: update++, message: { message_id: 1, from: { id: from, username: `pupil${from}` }, chat: { id: from, type: "private" }, text } }) }); same(r.status, 200, "webhook"); return tg.sent.at(-1); };
let bad = 0, n = 0; const problems = [];
const browser = await chromium.launch();
async function page(o = {}) { const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, ...o })).newPage(); p.setDefaultTimeout(12000); p.on("pageerror", (e) => problems.push(e.message)); return p; }
async function step(name, p, fn) {
  n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 500)}`); }
  await p?.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}.png`, fullPage: true }).catch(() => {});
}
async function login(p, who, password) { await p.goto(`${BASE}/login`); await p.fill('[name="identifier"]', who); await p.fill('[name="password"]', password); await p.click('button[type="submit"]'); }
const phoneOf = (d) => `+99893${d}${RUN}`, day = centreDay;

// ------------------------------------------------------------ two centres
for (const [i, w] of ["owner", "admin", "academic", "mentor", "ownerB"].entries()) {
  const email = `qa.rec.${RUN}.${w}@linguabc.test`;
  await must(service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${w}`, phone: phoneOf(i) } }), w);
  P[w] = createClient(API, KEY, opts); P[w].email = email; await must(P[w].auth.signInWithPassword({ email, password: PASS }), w);
}
const rpc = (w, fn, args) => must(P[w].rpc(fn, args), fn);
const center = await rpc("owner", "create_center", { p_name: `QA REC ${RUN}`, p_slug: `qa-rec-${RUN}`, p_owner_name: "QA owner" }); await rpc("ownerB", "create_center", { p_name: `QA REC ${RUN} B`, p_slug: `qa-rec-${RUN}-b`, p_owner_name: "QA B" });
const id = {}; for (const [r, w] of [["admin", "admin"], ["academic_manager", "academic"], ["mentor", "mentor"]]) { const [m] = await rpc("owner", "invite_member", { p_center: center, p_role: r, p_full_name: `QA ${w}` }); await rpc(w, "accept_invite", { p_code: m.invite_code }); id[w] = m.membership_id; }
const branch = (await must(P.owner.from("branches").insert({ center_id: center, name: "B" }).select("id").single(), "branch")).id, course = (await must(P.owner.from("courses").insert({ center_id: center, name: "K", code: "K", default_monthly_fee: 1000 }).select("id").single(), "course")).id;
const group = await rpc("admin", "create_group", { p_center: center, p_name: "Morning", p_course: course, p_branch: branch, p_start_date: day(-20), p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_start_time: "06:00", p_end_time: "07:00", p_mentor: id.mentor });
const S = {}; for (const w of ["Forgetful", "Leaver", "Stayer"]) { S[w] = (await must(P.admin.from("students").insert({ center_id: center, full_name: `${w} ${RUN}` }).select("id").single(), w)).id; await rpc("admin", "enroll_student", { p_student: S[w], p_group: group, p_start_date: day(-20) }); }

// ------------------------------------------------------------ recovery
const phone = phoneOf(7), FIRST = `First-${RUN}-pass`, SECOND = `Second-${RUN}-pass`;
const admin = await page(), old = await page(), fresh = await page({ viewport: { width: 390, height: 844 } });
const [inv] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "Forgetful", p_student: S.Forgetful });
let link;
await step("a student joins with a phone number and no email, and is signed in on the old phone", old, async () => {
  await old.goto(`${BASE}/join?code=${inv.invite_code}`); await old.fill('[name="phone"]', phone); await old.fill('[name="password"]', FIRST); await old.fill('[name="confirm"]', FIRST); await old.click('button[type="submit"]'); await old.waitForURL(/\/student/);
});
await step("the login page leads to help for them", fresh, async () => { await fresh.goto(`${BASE}/login`); await fresh.getByRole("link", { name: "Forgot?" }).click(); await fresh.getByText("administrator to send you a password link").waitFor(); });
const recover = async (p, who, pw, confirm = pw) => { await p.fill('[name="phone"]', who); await p.fill('[name="password"]', pw); await p.fill('[name="confirm"]', confirm); await p.click('button[type="submit"]'); };
const CHAT = 7e8 + Number(RUN), THIEF = CHAT + 1, email = `p${phone.slice(1)}@phone.linguabc.xyz`;
const session = async (pw) => { const c = createClient(API, KEY, opts); const d = await must(c.auth.signInWithPassword({ email, password: pw }), "sign in"); return d.session; };
const ask = async (why) => { await admin.goto(`${BASE}/students/${S.Forgetful}`); await admin.getByRole("button", { name: T("Reset password") }).click(); const d = admin.locator("dialog[open]"); await d.locator("select").selectOption(why); await d.getByRole("button", { name: T("Send the link") }).click(); return d; };
await step("no Telegram connected: the administrator can't start it, and there is no other way", admin, async () => {
  await login(admin, P.admin.email, PASS); await admin.waitForURL(/dashboard/);
  const d = await ask("in_person"); await d.getByText(T("This student has not connected Telegram for password recovery, so nobody can reset the password from here.")).waitFor();
  same(tg.sent.length, 0, "messages");
});
await step("the student connects their own Telegram: with their password, and the link works once", old, async () => {
  await old.goto(`${BASE}/student`); await old.getByRole("link", { name: "Connect your Telegram" }).click(); await old.waitForURL(/profile/);
  await old.fill('[name="password"]', "not-my-password"); await old.getByRole("button", { name: "Connect Telegram" }).click(); await old.getByText("The current password is wrong.").waitFor();
  await old.fill('[name="password"]', FIRST); await old.getByRole("button", { name: "Connect Telegram" }).click();
  const token = new URL(await old.getByRole("link", { name: "Open Telegram and press Start" }).getAttribute("href")).searchParams.get("start");
  const ok = await says(CHAT, `/start ${token}`); same([ok.chat_id, ok.text.startsWith("✅")], [CHAT, true], "answer");
  if (!(await says(THIEF, `/start ${token}`)).text.startsWith("⚠️")) throw new Error("the link worked twice");
  await old.reload(); await old.getByText(`@pupil${CHAT}`).waitFor();
});
await step("Telegram refuses the message: no link anywhere, and the reset is dead", admin, async () => {
  tg.refuse = true; const d = await ask("in_person"); await d.getByText(T("Telegram did not take the message, so there is no link. Ask the student to open the Jamy bot, then try again.")).waitFor(); tg.refuse = false;
  same((await d.innerText()).includes("/recover"), false, "a link on the page");
});
const seen = []; let before;
await step("the administrator starts it: the link goes to the student's Telegram, and nothing they receive contains it", admin, async () => {
  admin.on("response", (r) => { if (!/_next\/static/.test(r.url())) seen.push(r.text().catch(() => "")); }); before = tg.sent.length;
  const d = await ask("in_person"); await d.getByRole("status").waitFor(); same(tg.sent.length, before + 1, "messages");
  const m = tg.sent.at(-1); same([m.chat_id, m.protect_content, m.link_preview_options?.is_disabled], [CHAT, true, true], "message"); link = m.text.match(/http\S+\/recover#[0-9A-F]{32}$/)[0];
  const all = (await Promise.all(seen)).join("\n"); if (!all.length || all.includes(link.split("#")[1]) || all.includes("/recover#")) throw new Error("the administrator got the link");
});
await step("a student without a login has no such button; an email student is sent to the email way", admin, async () => {
  await admin.goto(`${BASE}/students/${S.Stayer}`); await admin.getByText(`Stayer ${RUN}`).first().waitFor(); same(await admin.getByRole("button", { name: T("Reset password") }).count(), 0, "buttons");
  const email = `qa.rec.${RUN}.st@linguabc.test`; await must(service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { phone: phoneOf(8) } }), "student");
  const c = createClient(API, KEY, opts); await must(c.auth.signInWithPassword({ email, password: PASS }), "student"); const [m] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "S", p_student: S.Stayer }); await must(c.rpc("accept_invite", { p_code: m.invite_code }), "accept");
  await admin.reload(); await admin.getByRole("button", { name: T("Reset password") }).click(); const d = admin.locator("dialog[open]"); await d.locator("select").selectOption("parent"); await d.getByRole("button", { name: T("Send the link") }).click(); await d.getByText(T('This student signed up with an email. They can use "Forgot?" on the login page.')).waitFor();
});
await step("an administrator who tries to take the account over gets nowhere", null, async () => {
  const again = await rpc("admin", "start_password_reset", { p_student: S.Forgetful, p_checked_by: "in_person" }); same(Object.keys(again[0]).sort(), ["expires_at", "reset_id"], "answer");
  const bot = await page(); for (const code of [again[0].reset_id, "0".repeat(32)]) { await bot.goto(`${BASE}/recover`); await bot.fill('[name="code"]', code); await recover(bot, phone, "Stolen-pass-1"); await bot.getByText("don't work together").waitFor(); }
  await bot.close();
  for (const [fn, a] of [["send_password_reset", { p_reset: again[0].reset_id }], ["claim_password_reset", { p_code: again[0].reset_id, p_phone: phone }], ["start_recovery_connect", { p_user: crypto.randomUUID() }], ["finish_recovery_connect", { p_token: "x", p_tg_user: THIEF, p_chat: THIEF, p_username: "x" }]]) for (const w of ["admin", "owner"]) if (!/permission/i.test((await P[w].rpc(fn, a)).error?.message ?? "")) throw new Error(`${w}: ${fn}`);
  for (const t of ["recovery_channels", "password_resets"]) if (!(await P.admin.from(t).select("*")).error) throw new Error(`reads ${t}`);
  for (const [w, x] of [["set aside", { membership_id: null }]]) if (!/already has a login/.test((await P.admin.from("students").update(x).eq("id", S.Forgetful)).error?.message ?? "")) throw new Error(w);
  if (!(await P.admin.rpc("invite_member", { p_center: center, p_role: "student", p_full_name: "Me", p_student: S.Forgetful })).error) throw new Error("invited in the student's place");
  // it replaced the student's link; the real one is asked for again
  const d = await ask("called_number"); await d.getByRole("status").waitFor(); link = tg.sent.at(-1).text.match(/http\S+$/)[0];
});
await step("nobody else can: academic manager, teacher, another centre's owner, a visitor, the student; nor use the server's half", null, async () => {
  const st = createClient(API, KEY, opts); await must(st.auth.signInWithPassword({ email, password: FIRST }), "student");
  for (const [w, c] of Object.entries({ academic: P.academic, mentor: P.mentor, ownerB: P.ownerB, visitor: createClient(API, KEY, opts), student: st })) {
    for (const [fn, a] of [["start_password_reset", { p_student: S.Forgetful, p_checked_by: "in_person" }], ["claim_password_reset", { p_code: "x", p_phone: phone }], ["finish_password_reset", { p_reset: crypto.randomUUID(), p_done: true }]]) if (!/forbidden|permission/i.test((await c.rpc(fn, a)).error?.message ?? "")) throw new Error(`${w}: ${fn}`);
    if (!(await c.from("password_resets").select("id")).error) throw new Error(`${w} reads password_resets`);
  }
});
const OLD = [], asOld = (x) => createClient(API, KEY, { ...opts, global: { headers: { Authorization: `Bearer ${x.access_token}` } } });
await step("the link on the student's phone: slips don't use it up, a wrong number is refused, then the password is set", fresh, async () => {
  OLD.push(await session(FIRST), await session(FIRST)); same((await must(asOld(OLD[0]).from("students").select("id"), "before")).length, 1, "the old token works before");
  const sent = []; fresh.on("request", (r) => sent.push(r.url())); await fresh.goto(link); const code = link.split("#")[1];
  await fresh.waitForFunction((c) => document.querySelector('[name="code"]')?.value === c, code);
  await recover(fresh, phone, SECOND, "different-1"); await fresh.getByText("Passwords do not match.").waitFor();
  await recover(fresh, phone, "short"); await fresh.getByText("at least 8 characters").waitFor();
  await recover(fresh, phoneOf(9), SECOND); await fresh.getByText("don't work together").waitFor();
  same(await fresh.inputValue('[name="code"]'), code, "the code is still there");
  // somebody keeps guessing at this account: its login is closed for 15 minutes (0114), but not for the one who has the link
  sql(`insert into app.login_attempts (account, client) select '${createHmac("sha256", process.env.SUPABASE_SECRET_KEY).update(`login:account:${email}`).digest("hex")}', md5(i::text) || md5(i::text) from generate_series(1, 50) i`);
  const late = await page(); await login(late, phone, FIRST); await late.getByText("Too many wrong passwords").first().waitFor(); await late.context().close();
  await recover(fresh, phone.replace(/(\d{2})$/, " $1"), SECOND); await fresh.getByText("Password changed").waitFor();
  if (sent.some((u) => u.includes(code))) throw new Error("the code is in an address sent to a server");
});
await step("access tokens given out before are refused at once: data, functions, files, account, refresh", null, async () => {
  for (const x of OLD) {
    if (JSON.parse(Buffer.from(x.access_token.split(".")[1], "base64url")).exp * 1000 < Date.now() + 6e5) throw new Error("the token has run out by itself: proves nothing");
    const c = asOld(x);
    for (const t of ["students", "memberships", "profiles", "notifications", "submissions", "invoices", "attendance_records"]) { const r = await c.from(t).select("*"); if (r.data?.length) throw new Error(`reads ${t}`); }
    if ((await c.rpc("my_recovery")).data) throw new Error("functions answer"); if ((await c.rpc("my_live_lessons")).data?.length) throw new Error("lessons");
    if ((await c.from("profiles").update({ full_name: "x" }).neq("id", crypto.randomUUID()).select("id")).data?.length) throw new Error("writes");
    if ((await c.storage.from("speaking-answers").list("")).data?.length) throw new Error("files");
    if (!(await createClient(API, KEY, opts).auth.getUser(x.access_token)).error) throw new Error("the account");
    if (!(await createClient(API, KEY, opts).auth.refreshSession({ refresh_token: x.refresh_token })).error) throw new Error("refresh");
  }
});
await step("the old phone, page still open, is out: no student page, and a way to log in again", old, async () => {
  await old.goto(`${BASE}/student/profile`); await old.getByText("This device was signed out").waitFor(); same(await old.getByText(`Forgetful`).count(), 0, "name");
  await old.goto(`${BASE}/student/homework`); await old.getByRole("button", { name: "Log in again" }).click(); await old.waitForURL(/\/login/);
});
await step("the new password works, the old one doesn't; the administrator is still signed in", fresh, async () => {
  await login(fresh, phone, FIRST); await fresh.getByText("Invalid email/phone or password.").waitFor();
  await login(fresh, phone, SECOND); await fresh.waitForURL(/\/student/);
  await admin.goto(`${BASE}/dashboard`); same(new URL(admin.url()).pathname, "/dashboard", "administrator");
});
await step("the link is spent; the student is told; the audit log has every step and no code", fresh, async () => {
  const again = await page(); await again.goto(link); await again.waitForFunction(() => document.querySelector('[name="code"]')?.value); await recover(again, phone, "Third-password"); await again.getByText("don't work together").waitFor();
  await fresh.goto(`${BASE}/student`); await fresh.getByRole("button", { name: "Notifications" }).first().click(); await fresh.getByText("Password changed").waitFor();
  const log = await must(P.owner.from("audit_log").select("action, new_data").eq("table_name", "password_resets").order("id"), "log"); same(log.map((l) => l.action), ["issue", "send", "not_delivered", "issue", "send", "issue", "issue", "send", "wrong_phone", "claim", "use"], "steps"); if (JSON.stringify(log).includes(link.split("#")[1])) throw new Error("the code is in the log");
});

// ------------------------------------------------------------ attendance page
const lessons = await must(service.from("lessons").select("id, starts_at").eq("group_id", group).gte("starts_at", `${day(-5)}T00:00:00+05:00`).lte("starts_at", `${day(-1)}T23:00:00+05:00`).order("starts_at"), "lessons");
await rpc("mentor", "mark_attendance", { p_lesson: lessons.at(-1).id, p_records: [{ student_id: S.Leaver, status: "present" }] });
await rpc("admin", "end_enrollment", { p_enrollment: (await must(service.from("enrollments").select("id").eq("student_id", S.Leaver).single(), "enrolment")).id, p_last_day: day(-3), p_reason: "price" });
const names = (p) => p.locator("li:has(button) span.flex-1").allInnerTexts().then((x) => x.map((s) => s.split(" ")[0]).sort()), save = async (p) => { await p.getByRole("button", { name: T("Mark the rest present") }).click(); await p.getByRole("button", { name: T("Save attendance") }).click(); await p.getByText(T("Saved"), { exact: false }).first().waitFor(); };
await step("a lesson before the last day still lists the student who left, and can be marked", admin, async () => { await admin.goto(`${BASE}/attendance/${lessons[0].id}`); same(await names(admin), ["Forgetful", "Leaver", "Stayer"], "list"); await save(admin); same((await must(service.from("attendance_records").select("id").eq("lesson_id", lessons[0].id), "marks")).length, 3, "marks"); });
await step("a lesson after it doesn't, saving it works, and the mark made before is kept", admin, async () => {
  await admin.goto(`${BASE}/attendance/${lessons.at(-1).id}`); same(await names(admin), ["Forgetful", "Stayer"], "list"); await save(admin);
  same((await must(service.from("attendance_records").select("student_id").eq("lesson_id", lessons.at(-1).id), "marks")).map((m) => m.student_id).sort(), Object.values(S).sort(), "marks");
});
await step("the teacher's page opens and saves as before", admin, async () => { const p = await page(); await login(p, P.mentor.email, PASS); await p.waitForURL(/today/); await p.goto(`${BASE}/attendance`); await p.getByText("Morning").first().waitFor(); await p.goto(`${BASE}/attendance/${lessons[1].id}`); same(await names(p), ["Forgetful", "Stayer"], "list"); await save(p); await p.close(); });
await browser.close(); if (problems.length) { bad++; console.log("FAIL  errors in the browser:", [...new Set(problems)].slice(0, 5)); }
console.log(`${n - Math.min(bad, n)}/${n} passed (${OUT})`); process.exit(bad ? 1 : 0);
