// What 0095 changes in the pages, in a real browser: a student who joined with
// a phone only forgets the password and gets back in with a link from the
// centre; who can't make such a link; the attendance page after a student left.
// Local stack only (tests/e2e/local-stack.sh, the app on :3100). No AI.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/recovery-qa.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x)) throw new Error("local stack only");
const OUT = process.env.QA_OUT ?? "/tmp/recovery-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } };
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, opts), P = {};
const must = async (q, what) => { const r = await q; if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const T = (en) => new RegExp([en, uz[en]].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+")).join("|"));
let bad = 0, n = 0; const problems = [];
const browser = await chromium.launch();
async function page(o = {}) { const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, ...o })).newPage(); p.setDefaultTimeout(12000); p.on("pageerror", (e) => problems.push(e.message)); return p; }
async function step(name, p, fn) {
  n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 500)}`); }
  await p?.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}.png`, fullPage: true }).catch(() => {});
}
async function login(p, who, password) { await p.goto(`${BASE}/login`); await p.fill('[name="identifier"]', who); await p.fill('[name="password"]', password); await p.click('button[type="submit"]'); }
const phoneOf = (d) => `+99893${d}${RUN}`, day = (k) => new Date(Date.now() + 5 * 3600e3 + k * 864e5).toISOString().slice(0, 10);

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
await step("the login page leads to help for them", fresh, async () => { await fresh.goto(`${BASE}/login`); await fresh.getByRole("link", { name: "Forgot?" }).click(); await fresh.getByText("administrator for a password link").waitFor(); });
await step("the administrator makes a link; it needs a reason and shows the end of the phone number", admin, async () => {
  await login(admin, P.admin.email, PASS); await admin.waitForURL(/dashboard/); await admin.goto(`${BASE}/students/${S.Forgetful}`);
  await admin.getByRole("button", { name: T("Reset password") }).click(); const d = admin.locator("dialog[open]");
  await d.getByRole("button", { name: T("Make the link") }).click(); same(await d.locator("select:invalid").count(), 1, "no reason chosen");
  await d.locator("select").selectOption("in_person"); await d.getByRole("button", { name: T("Make the link") }).click();
  link = (await d.getByText(/\/recover#/).innerText()).trim(); if (!/\/recover#[0-9A-F]{16}$/.test(link)) throw new Error("link"); await d.locator("p", { hasText: new RegExp(phone.slice(-4)) }).waitFor();
});
await step("a student without a login has no such button; an email student is sent to the email way", admin, async () => {
  await admin.goto(`${BASE}/students/${S.Stayer}`); await admin.getByText(`Stayer ${RUN}`).first().waitFor(); same(await admin.getByRole("button", { name: T("Reset password") }).count(), 0, "buttons");
  const email = `qa.rec.${RUN}.st@linguabc.test`; await must(service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { phone: phoneOf(8) } }), "student");
  const c = createClient(API, KEY, opts); await must(c.auth.signInWithPassword({ email, password: PASS }), "student"); const [m] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "S", p_student: S.Stayer }); await must(c.rpc("accept_invite", { p_code: m.invite_code }), "accept");
  await admin.reload(); await admin.getByRole("button", { name: T("Reset password") }).click(); const d = admin.locator("dialog[open]"); await d.locator("select").selectOption("parent"); await d.getByRole("button", { name: T("Make the link") }).click(); await d.getByText(T('This student signed up with an email. They can use "Forgot?" on the login page.')).waitFor();
});
await step("nobody else can: academic manager, teacher, another centre's owner, a visitor, the student; nor use the server's half", null, async () => {
  const st = createClient(API, KEY, opts); await must(st.auth.signInWithPassword({ email: `p${phone.slice(1)}@phone.linguabc.xyz`, password: FIRST }), "student");
  for (const [w, c] of Object.entries({ academic: P.academic, mentor: P.mentor, ownerB: P.ownerB, visitor: createClient(API, KEY, opts), student: st })) {
    for (const [fn, a] of [["start_password_reset", { p_student: S.Forgetful, p_checked_by: "in_person" }], ["claim_password_reset", { p_code: "x", p_phone: phone }], ["finish_password_reset", { p_reset: crypto.randomUUID(), p_done: true }]]) if (!/forbidden|permission/i.test((await c.rpc(fn, a)).error?.message ?? "")) throw new Error(`${w}: ${fn}`);
    if (!(await c.from("password_resets").select("id")).error) throw new Error(`${w} reads password_resets`);
  }
});
const recover = async (p, who, pw, confirm = pw) => { await p.fill('[name="phone"]', who); await p.fill('[name="password"]', pw); await p.fill('[name="confirm"]', confirm); await p.click('button[type="submit"]'); };
await step("the link on the student's phone: slips don't use it up, a wrong number is refused, then the password is set", fresh, async () => {
  const sent = []; fresh.on("request", (r) => sent.push(r.url())); await fresh.goto(link); const code = link.split("#")[1];
  await fresh.waitForFunction((c) => document.querySelector('[name="code"]')?.value === c, code);
  await recover(fresh, phone, SECOND, "different-1"); await fresh.getByText("Passwords do not match.").waitFor();
  await recover(fresh, phone, "short"); await fresh.getByText("at least 8 characters").waitFor();
  await recover(fresh, phoneOf(9), SECOND); await fresh.getByText("don't work together").waitFor();
  same(await fresh.inputValue('[name="code"]'), code, "the code is still there");
  await recover(fresh, phone.replace(/(\d{2})$/, " $1"), SECOND); await fresh.getByText("Password changed").waitFor();
  if (sent.some((u) => u.includes(code))) throw new Error("the code is in an address sent to a server");
});
await step("the new password works, the old one doesn't, and the old phone is signed out", fresh, async () => {
  await login(fresh, phone, FIRST); await fresh.getByText("Invalid email/phone or password.").waitFor();
  await login(fresh, phone, SECOND); await fresh.waitForURL(/\/student/);
  const u = (await must(service.from("memberships").select("user_id").eq("id", inv.membership_id).single(), "user")).user_id, email = `p${phone.slice(1)}@phone.linguabc.xyz`;
  // the old session's refresh token is dead: its cookie is the only thing the old phone has
  const cookies = (await old.context().cookies()).filter((c) => /auth-token/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.value).join("").replace(/^base64-/, "");
  const token = JSON.parse(Buffer.from(cookies, "base64url").toString()).refresh_token; if (!token || !u || !email) throw new Error("no session on the old phone");
  if (!(await createClient(API, KEY, opts).auth.refreshSession({ refresh_token: token })).error) throw new Error("the old phone stays signed in");
});
await step("the link is spent; the student is told; the audit log has every step and no code", fresh, async () => {
  const again = await page(); await again.goto(link); await again.waitForFunction(() => document.querySelector('[name="code"]')?.value); await recover(again, phone, "Third-password"); await again.getByText("don't work together").waitFor();
  await fresh.goto(`${BASE}/student`); await fresh.getByRole("button", { name: "Notifications" }).first().click(); await fresh.getByText("Password changed").waitFor();
  const log = await must(P.owner.from("audit_log").select("action, new_data").eq("table_name", "password_resets").order("id"), "log"); same(log.map((l) => l.action), ["issue", "wrong_phone", "claim", "use"], "steps"); if (JSON.stringify(log).includes(link.split("#")[1])) throw new Error("the code is in the log");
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
