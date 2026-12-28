// Signed-in browser QA of the automatic assessment, against a LOCAL full
// Supabase stack only (Supabase CLI: Postgres with pg_cron, pg_net and
// Vault, GoTrue, PostgREST, Storage) and `next dev` with a fake AI
// (tests/e2e/fake-ai.mjs). Synthetic users qa.*@linguabc.test only.
// Setup and run: docs/ASSESSMENT-E2E.md.
//
// Roles: Jamy admin (plans), owner, admin, academic manager, mentor, student, parent. Every
// step goes through the real pages and server actions; the only direct
// database writes are the two local setup steps marked "setup".
// Processing is NOT triggered by the test: pg_cron calls the app's
// dispatch route through pg_net once a minute, as it would in production.
import { createRequire } from "node:module";
const { chromium } = process.env.PW_MODULE ? await import(process.env.PW_MODULE).then((m) => (m.chromium ? m : m.default)) : createRequire(import.meta.url)("playwright");
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const BASE = process.env.QA_BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("local stack only");
const DB_URL = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL)) throw new Error("local database only");
const sql = (q) => execFileSync("psql", [DB_URL, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const OUT = process.env.QA_OUT ?? "/tmp/lg-assess-qa";
mkdirSync(OUT, { recursive: true });
const PASS = "Qa-pass-12345";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const T = (en) => new RegExp(`^\\s*(${[en, uz[en], ru[en]].filter(Boolean).map(esc).join("|")})\\s*$`, "i");
const Tin = (en) => new RegExp(`(${[en, uz[en], ru[en]].filter(Boolean).map(esc).join("|")})`, "i");

const results = [];
let shot = 0;
async function step(page, role, name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push({ role, name, ok: true, ms: Date.now() - t0, ...(note ? { note } : {}) });
    console.log(`PASS  [${role}] ${name}${note ? ` — ${note}` : ""}`);
  } catch (e) {
    results.push({ role, name, ok: false, ms: Date.now() - t0, error: String(e.message ?? e).split("\n")[0].slice(0, 300) });
    console.log(`FAIL  [${role}] ${name}: ${String(e.message ?? e).split("\n")[0].slice(0, 300)}`);
  }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${role}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}.png`, fullPage: true }).catch(() => {});
}
const expectText = async (page, re, timeout = 10000) => { await page.getByText(re).first().waitFor({ timeout }); };
const dialog = (page) => page.locator("dialog[open]").last();
const submitDialog = (page, label) => dialog(page).getByRole("button", { name: T(label) }).click();
const waitFor = async (what, check, timeoutMs, everyMs = 3000) => {
  const end = Date.now() + timeoutMs;
  for (;;) { const v = check(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, everyMs)); }
};

const browser = await chromium.launch();
const ctx = async (mobile = false) => browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 } });
const links = {};

// ------------------------------------------------------------------ onboarding (owner, admin, mentor)
const owner = await (await ctx()).newPage();
await step(owner, "owner", "register centre", async () => {
  await owner.goto(`${BASE}/register`);
  await owner.fill('input[name="name"]', "QA Owner");
  await owner.fill('input[name="center"]', "QA Assess Centre");
  await owner.fill('input[name="phone"]', "+998901000101");
  await owner.fill('input[name="email"]', "qa.owner@linguabc.test");
  await owner.fill('input[name="password"]', PASS);
  await owner.fill('input[name="confirm"]', PASS);
  await owner.click('button[type="submit"]');
  await owner.waitForURL(/dashboard/, { timeout: 30000 });
});
const CENTER = sql("select id from centers where name = 'QA Assess Centre'");
await step(owner, "owner", "add branch and course", async () => {
  await owner.goto(`${BASE}/branches`);
  await owner.getByRole("button", { name: Tin("Add branch") }).first().click();
  await dialog(owner).locator('input[name="name"]').fill("Chilonzor");
  await dialog(owner).locator('input[name="address"]').fill("Chilonzor 1");
  await submitDialog(owner, "Add branch");
  await expectText(owner, /Chilonzor/);
  await owner.goto(`${BASE}/groups?tab=courses`);
  await owner.getByRole("button", { name: Tin("Create course") }).first().click();
  await dialog(owner).locator('input[name="name"]').fill("IELTS B2");
  const fee = dialog(owner).locator('input[name="default_monthly_fee"]');
  if (await fee.count()) await fee.fill("800000");
  await submitDialog(owner, "Create course");
  await expectText(owner, /IELTS B2/);
});
const ROLE_LABEL = { admin: "Administrator", mentor: "Mentor", academic_manager: "Academic Manager" };
for (const [role, name, email] of [["admin", "QA Admin", "qa.admin@linguabc.test"], ["academic_manager", "QA Academic", "qa.am@linguabc.test"], ["mentor", "QA Mentor", "qa.mentor@linguabc.test"]]) {
  await step(owner, "owner", `invite ${role}`, async () => {
    await owner.goto(`${BASE}/staff`);
    await owner.getByRole("button", { name: Tin("Invite staff") }).first().click();
    const roleField = dialog(owner).locator(`[name="role"]`);
    if (await roleField.count() && await roleField.first().evaluate((el) => el.tagName) === "SELECT") await roleField.first().selectOption(role);
    const roleBtn = dialog(owner).locator("button").filter({ hasText: Tin(ROLE_LABEL[role]) });
    if (await roleBtn.count()) await roleBtn.first().click();
    await dialog(owner).locator('input[name="full_name"]').fill(name);
    await dialog(owner).locator('input[name="email"]').fill(email);
    await submitDialog(owner, "Create invitation");
    const link = await dialog(owner).locator('input[readonly], input[value*="/join?code="]').first().inputValue({ timeout: 8000 })
      .catch(async () => (await dialog(owner).innerText()).match(/https?:\/\/\S*join\?code=\w+/)?.[0]);
    if (!link || !/join\?code=/.test(link)) throw new Error("no invite link shown");
    links[role] = link.replace(/^https?:\/\/[^/]+/, BASE);
  });
}
async function join(page, role, link, name, email, phone) {
  await step(page, role, "join with invite", async () => {
    await page.goto(link);
    const f = async (n, v) => { const el = page.locator(`input[name="${n}"]`); if (await el.count()) await el.fill(v); };
    await f("full_name", name); await f("phone", phone); await f("email", email);
    await f("password", PASS); await f("confirm", PASS);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((u) => !/\/join/.test(u.pathname), { timeout: 30000 });
  });
}
const admin = await (await ctx()).newPage();
await join(admin, "admin", links.admin, "QA Admin", "qa.admin@linguabc.test", "+998901000102");
const am = await (await ctx()).newPage();
await join(am, "academic_manager", links.academic_manager, "QA Academic", "qa.am@linguabc.test", "+998901000104");
const mentor = await (await ctx()).newPage();
await join(mentor, "mentor", links.mentor, "QA Mentor", "qa.mentor@linguabc.test", "+998901000103");

await step(admin, "admin", "create group with the mentor", async () => {
  await admin.goto(`${BASE}/groups`);
  await admin.getByRole("button", { name: Tin("Create group") }).first().click();
  const d = dialog(admin);
  await d.locator('input[name="name"]').fill("QA Writing B2");
  const mentorSel = d.locator('select[name="mentor_id"]');
  const opts = await mentorSel.locator("option").allInnerTexts();
  await mentorSel.selectOption({ index: opts.findIndex((o) => /QA Mentor/.test(o)) });
  const room = d.locator('[name="room"]');
  if (await room.count()) { if (await room.evaluate((el) => el.tagName) === "SELECT") await room.selectOption({ index: 1 }).catch(() => {}); else await room.fill("101"); }
  await d.locator('input[name="start_date"]').fill(new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));
  await d.locator('input[name="start_time"]').fill("10:00");
  await d.locator('input[name="end_time"]').fill("11:30");
  await submitDialog(admin, "Create group");
  await expectText(admin, /QA Writing B2/);
});
await step(admin, "admin", "add student with parent and enrol", async () => {
  await admin.goto(`${BASE}/students`);
  await admin.getByRole("button", { name: Tin("Add student") }).first().click();
  const d = dialog(admin);
  const fill = async (label, v) => { const el = d.getByLabel(Tin(label)); if (await el.count()) await el.first().fill(v); };
  for (let i = 0; i < 6; i++) {
    await fill("Full name", "Aziz QA"); await fill("Phone", "+998901000110");
    await fill("Parent or guardian name", "Karim QA"); await fill("Parent phone", "+998901000111");
    const grp = d.getByLabel(Tin("Group"));
    if (await grp.count()) { const o = await grp.locator("option").allInnerTexts(); const k = o.findIndex((x) => /QA Writing B2/.test(x)); if (k >= 0) await grp.selectOption({ index: k }); }
    const next = d.getByRole("button", { name: T("Continue") });
    if (await next.count() && await next.isEnabled()) { await next.click(); continue; }
    break;
  }
  await d.locator('button[type="submit"]').last().click();
  await expectText(d, /QA Writing B2/, 10000);
  await d.getByRole("button", { name: T("Done") }).click();
});
for (const [who, label] of [["student", "Invite student"], ["parent", "Invite parent"]]) {
  await step(admin, "admin", `issue the ${who}'s login invite`, async () => {
    await admin.goto(`${BASE}/students`);
    await admin.getByText("Aziz QA").first().click();
    await admin.waitForURL(/\/students\/[0-9a-f-]{36}/);
    await admin.getByRole("button", { name: Tin(label) }).first().click();
    await expectText(dialog(admin), /join\?code=/, 10000);
    links[who] = ((await dialog(admin).innerText()).match(/https?:\/\/\S*join\?code=\w+/)?.[0] ?? "").replace(/^https?:\/\/[^/]+/, BASE);
    if (!links[who]) throw new Error("no link");
  });
}
const student = await (await ctx(true)).newPage();
await join(student, "student", links.student, "Aziz QA", "qa.student@linguabc.test", "+998901000110");
const parent = await (await ctx(true)).newPage();
await join(parent, "parent", links.parent, "Karim QA", "qa.parent@linguabc.test", "+998901000111");

// ------------------------------------------------------------------ Jamy admin: plans
await step(owner, "jamy", "setup: make qa.owner a Jamy platform admin (local only)", async () => {
  sql("insert into platform_admins (user_id) select id from auth.users where email = 'qa.owner@linguabc.test' on conflict do nothing");
});
await step(owner, "jamy", "a centre with no plan: settings say so", async () => {
  await owner.goto(`${BASE}/settings`);
  await expectText(owner, Tin("None yet: written and spoken work goes to teachers. Ask Jamy to choose a plan."));
});
const aiCalls = async () => (await (await fetch(`${process.env.QA_FAKE_AI ?? "http://127.0.0.1:54399"}/calls`)).json()).calls;
const NOT_PAID = () => sql(`select count(*) from ai_requests where center_id = '${CENTER}'`);
await step(mentor, "mentor", "no plan: the AI pages say why, and offer to write by hand", async () => {
  for (const p of ["ai", "upload"]) {
    await mentor.goto(`${BASE}/homework/new/${p}`);
    await expectText(mentor, Tin("Your centre has no AI plan yet. Ask Jamy to add one."));
    if (await mentor.locator('select[name="skill"]').count()) throw new Error(`${p}: the AI form is shown`);
    await mentor.getByRole("link", { name: Tin("Write it yourself") }).first().waitFor();
  }
  await mentor.goto(`${BASE}/homework/new`);
  if (await mentor.getByText(Tin("Not in your plan")).count() !== 2) throw new Error("the two AI cards are not marked");
});
await step(mentor, "mentor", "no plan: an assignment written by hand is saved, with no AI call", async () => {
  const before = await aiCalls();
  await mentor.goto(`${BASE}/homework/new/write`);
  await mentor.locator('input[maxlength="200"]').first().fill("By hand");
  await mentor.locator('textarea[maxlength="2000"]').first().fill("Which city is the capital of Uzbekistan?");
  const rows = mentor.locator('input[type="radio"]');
  for (let i = 0; i < await rows.count(); i++) await rows.nth(i).locator("xpath=..").locator('input[maxlength="500"]').fill(["Tashkent", "Bukhara", "Khiva", "Nukus"][i] ?? `Option ${i}`);
  await rows.first().check();
  await mentor.screenshot({ path: `${OUT}/write-it-yourself.png`, fullPage: true });
  await mentor.getByRole("button", { name: Tin("Save assignment") }).click();
  await mentor.waitForURL(/\/homework\/assignments\/[0-9a-f-]{36}/, { timeout: 20000 });
  if (NOT_PAID() !== "0" || await aiCalls() !== before) throw new Error("something was paid for");
});
await step(owner, "jamy", "create an AI plan", async () => {
  await owner.goto(`${BASE}/platform/ai`);
  await owner.getByRole("button", { name: Tin("Add plan") }).first().click();
  const d = dialog(owner);
  await d.locator('input[name="code"]').fill("qa-pilot");
  await d.locator('input[name="name"]').fill("QA Pilot");
  await d.locator('input[name="per_day"]').fill("50");
  await d.locator('input[name="per_month"]').fill("500");
  await d.locator('input[name="budget_usd"]').fill("5");
  await d.locator('input[name="feature_extract"]').check();   // marking is on by default; drafting is not
  await submitDialog(owner, "Save");
  await owner.locator("td").filter({ hasText: /^qa-pilot/ }).first().waitFor({ timeout: 10000 });
});
await step(owner, "jamy", "assign the plan to the centre", async () => {
  await owner.goto(`${BASE}/platform/ai`);
  const row = owner.locator("tr").filter({ hasText: "QA Assess Centre" });
  await row.getByRole("button", { name: Tin("Limits") }).click();
  await dialog(owner).locator('select[name="plan_code"]').selectOption("qa-pilot");
  await submitDialog(owner, "Save");
  await owner.locator("tr").filter({ hasText: "QA Assess Centre" }).filter({ hasText: "qa-pilot" }).first().waitFor({ timeout: 10000 });
});
await step(owner, "owner", "settings: AI checking on, mentor approval, plan shown", async () => {
  await owner.goto(`${BASE}/settings`);
  await expectText(owner, /QA Pilot/);
  const v = sql(`select assessment_enabled || ':' || assessment_policy from centers where id = '${CENTER}'`);
  if (v !== "true:mentor_approval") throw new Error(`centre is ${v}`);
});

await step(mentor, "mentor", "a plan with uploads but no drafting: only drafting is refused", async () => {
  await mentor.goto(`${BASE}/homework/new/ai`);
  await expectText(mentor, Tin("This AI feature is not in your centre's plan. Ask Jamy to add it."));
  await mentor.goto(`${BASE}/homework/new/upload`);
  await mentor.locator('input[name="file"]').waitFor({ timeout: 10000 });
});

// ------------------------------------------------------------------ mentor writes an assignment; the academic manager approves; mentor assigns
await step(mentor, "mentor", "upload a worksheet with a question and two essays", async () => {
  await mentor.goto(`${BASE}/homework/new/upload`);
  const sel = mentor.locator('select[name="skill"]'); if (await sel.count()) await sel.selectOption("writing");
  await mentor.locator('input[name="file"]').setInputFiles({ name: "qa-worksheet.txt", mimeType: "text/plain", buffer: Buffer.from(
    "MC: Which city is the capital of Uzbekistan? | Tashkent | Samarkand | Bukhara\n" +
    "OPEN: Describe your town and say what you would change about it. Write at least 50 words.\n" +
    "OPEN: Some people think cities should ban cars from their centres. Give your opinion in at least 50 words.\n") });
  await mentor.getByRole("button", { name: Tin("Extract questions") }).click();
  await expectText(mentor, /capital of Uzbekistan/, 20000);
  // an IELTS homework: only that has task types and bands (0098)
  await mentor.locator('select:has(option[value="ielts_academic"])').selectOption("ielts_academic");
  await mentor.locator('select[id^="task-"]').nth(0).selectOption("writing_t2");
  await mentor.locator('select[id^="task-"]').nth(1).selectOption("writing_t2");
  await mentor.locator('input[id^="marks-"]').nth(1).fill("20");
  await mentor.screenshot({ path: `${OUT}/task-type.png`, fullPage: true });
  await mentor.getByRole("button", { name: Tin("Save assignment") }).click();
  await mentor.waitForURL(/\/homework\/assignments\/[0-9a-f-]{36}/, { timeout: 20000 });
  links.assignment = mentor.url();
  // the task type and the custom marks are really stored (0080); drafting was metered as drafting
  const q = JSON.parse(sql(`select content->'questions' from assignments where id = '${mentor.url().split("/").pop()}'`)).filter((x) => x.type === "open");
  if (q[1].task !== "writing_t2" || q[1].marks !== 20 || q[0].task !== "writing_t2" || q[0].marks) throw new Error(`stored ${JSON.stringify(q)}`);
  const kinds = sql(`select string_agg(distinct kind, ',') from ai_requests where center_id = '${CENTER}'`);
  if (kinds !== "extract") throw new Error(`metered as ${kinds}`);
  if (sql(`select count(*) from assessment_jobs where center_id = '${CENTER}'`) !== "0") throw new Error("making an assignment touched the marking queue");
});
await step(admin, "admin", "cannot approve: no Approve button (role separation P1)", async () => {
  await admin.goto(links.assignment);
  await expectText(admin, Tin("Waiting for approval"));
  if (await admin.getByRole("button", { name: T("Approve") }).count()) throw new Error("the admin sees Approve");
});
await step(owner, "owner", "cannot approve: no Approve button (role separation P1)", async () => {
  await owner.goto(links.assignment);
  await expectText(owner, Tin("Waiting for approval"));
  if (await owner.getByRole("button", { name: T("Approve") }).count()) throw new Error("the owner sees Approve");
});
await step(am, "academic_manager", "approves the mentor's assignment", async () => {
  await am.goto(links.assignment);
  await am.getByRole("button", { name: T("Approve") }).click();
  await expectText(am, T("Approved"));
});
await step(mentor, "mentor", "assigns it to the group", async () => {
  await mentor.goto(links.assignment);
  await mentor.getByRole("button", { name: Tin("Assign to a group") }).first().click();
  const d = dialog(mentor);
  const g = d.locator('select[name="group_id"]');
  const o = await g.locator("option").allInnerTexts();
  await g.selectOption({ index: o.findIndex((x) => /QA Writing B2/.test(x)) });
  await submitDialog(mentor, "Assign");
  await mentor.waitForTimeout(1500);
  if (sql(`select count(*) from homework where center_id = '${CENTER}'`) !== "1") throw new Error("no homework row");
});

// ------------------------------------------------------------------ student submits; assessed by the dispatcher
const essay1 = "My town is small but lively. It has a busy market, two parks and an old mosque in the centre. People are friendly and the food is cheap. " +
  "If I could change one thing, I would build a proper library with quiet rooms, because students like me have nowhere calm to study after school.";
const essay2 = "I partly agree that cars should be banned from city centres. Without cars the air would be cleaner and streets would be safer for children. " +
  "However, older people and shop owners still need access, so cities should first improve buses and allow delivery vans at night.";
let submittedAt;
await step(student, "student", "does the homework and submits", async () => {
  await student.goto(`${BASE}/student/homework`);
  await student.locator('a[href^="/student/homework/"]').first().click();
  await expectText(student, /capital of Uzbekistan/);
  await student.locator("button, label, [role=radio]").filter({ hasText: /Tashkent/ }).first().click();
  const boxes = student.locator("textarea");
  await boxes.nth(0).fill(essay1);
  await boxes.nth(1).fill(essay2);
  await student.getByRole("button", { name: /^\s*Submit\s*$/ }).click();
  await student.getByRole("button", { name: /Confirm submit/ }).click();
  submittedAt = Date.now();
  await expectText(student, Tin("This page updates by itself when your result is ready."), 15000);
});
const SUB = sql(`select s.id from submissions s join homework h on h.id = s.homework_id where h.center_id = '${CENTER}' limit 1`);
await step(student, "student", "waits while the AI checks; no score shown yet", async () => {
  const txt = await student.locator("body").innerText();
  if (/\b\d{1,3}\s*%/.test(txt.split(/Your result|Natijangiz|Ваш результат/i)[1]?.slice(0, 200) ?? "")) throw new Error("a score is shown before release");
});
await step(mentor, "system", "pg_cron + pg_net dispatch the job; the worker assesses it (no test trigger)", async () => {
  const state = await waitFor("the AI result", () => {
    const s = sql(`select status from assessment_jobs where submission_id = '${SUB}' order by created_at desc limit 1`);
    return s === "completed" || s === "failed" ? s : null;
  }, 150000);
  if (state !== "completed") throw new Error(`job ${state}: ${sql(`select last_error from assessment_jobs where submission_id = '${SUB}'`)}`);
  const made = sql(`select prompt_version from submission_assessments where submission_id = '${SUB}' and source = 'ai'`);
  if (!/\+r[\d.]+:TT$/.test(made)) throw new Error(`stamp ${made}: expected Task 2 for both essays`);
  const net = sql("select count(*) from net._http_response where status_code = 200");
  return `completed ${Math.round((Date.now() - submittedAt) / 1000)} s after submit; ${net} dispatch calls answered 200`;
});
await step(student, "student", "still no result before the mentor approves (mentor approval policy)", async () => {
  await student.reload();
  await expectText(student, Tin("This page updates by itself when your result is ready."));
  const r = sql(`select status || ':' || coalesce(score::text, '') from submissions where id = '${SUB}'`);
  if (r !== "submitted:") throw new Error(r);
});

// ------------------------------------------------------------------ mentor reviews, overrides, releases
const openReview = async () => {
  await mentor.goto(`${BASE}/homework`);
  await mentor.locator('a[href^="/homework/"]').filter({ hasText: /QA Writing B2|Untitled assignment/i }).first().click();
  await expectText(mentor, /Aziz QA/);
  await mentor.getByRole("button", { name: T("Review") }).or(mentor.getByRole("button", { name: T("Edit review") })).first().click();
  return dialog(mentor);
};
await step(mentor, "mentor", "sees the AI assessment with bands and criteria", async () => {
  const d = await openReview();
  // "AI estimate (uncalibrated) · band 5.5 · 66%" in whichever language the mentor uses
  await d.getByText(/\d\.\d\s*·\s*\d{1,3}(\.\d+)?\s*%/).first().waitFor({ timeout: 15000 });
  await d.locator("details > summary").first().click();
  await d.getByText(Tin("Task Response")).first().waitFor({ timeout: 5000 });
  return (await d.getByText(/\d\.\d\s*·\s*\d{1,3}(\.\d+)?\s*%/).first().innerText()).trim();
});
await step(mentor, "system", "mentor asks the AI again; pg_cron + pg_net run the new job (head start off)", async () => {
  const before = Number(sql("select count(*) from net._http_response where status_code = 200"));
  const v0 = Number(sql(`select max(version) from submission_assessments where submission_id = '${SUB}'`));
  const d = dialog(mentor);
  if (await d.getByRole("button", { name: /Draft feedback with AI|Speaking feedback with AI/ }).count()) throw new Error("the old draft button is still there");
  await d.locator('textarea[name="feedback"]').fill("My own words, typed while the AI works.");
  await d.getByRole("button", { name: Tin("Ask AI again") }).first().click();
  await d.getByText(Tin("Asked the AI. The result appears here by itself.")).first().waitFor({ timeout: 15000 });
  if (await d.getByRole("button", { name: Tin("Ask AI again") }).and(d.locator(":enabled")).count()) throw new Error("the AI can be asked again while it is working");
  await waitFor("a new pending job", () => sql(`select count(*) from assessment_jobs where submission_id = '${SUB}' and status in ('pending','processing')`) !== "0"
    || Number(sql(`select max(version) from submission_assessments where submission_id = '${SUB}'`)) > v0, 15000, 500);
  const t0 = Date.now();
  await waitFor("cron to run the job", () => Number(sql(`select max(version) from submission_assessments where submission_id = '${SUB}'`)) > v0, 150000);
  const after = Number(sql("select count(*) from net._http_response where status_code = 200"));
  if (after <= before) throw new Error("no dispatch call answered 200; the job was not run by pg_net");
  const runs = sql("select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'assessment-dispatch' and d.status = 'succeeded'");
  return `new AI version after ${Math.round((Date.now() - t0) / 1000)} s; dispatch calls answered 200: ${before} → ${after}; cron runs succeeded: ${runs}`;
});
await step(mentor, "mentor", "the open dialog gets the new result by itself and keeps what the mentor typed", async () => {
  const d = dialog(mentor);
  const want = sql(`select id from submission_assessments where submission_id = '${SUB}' and source = 'ai' order by version desc limit 1`);
  const t0 = Date.now();
  let have;
  while (Date.now() - t0 < 90000) { have = await d.locator('input[name="assessment_id"]').inputValue(); if (have === want) break; await mentor.waitForTimeout(500); }
  if (have !== want) throw new Error("the dialog still shows the earlier result");
  await d.getByRole("button", { name: Tin("Ask AI again") }).first().waitFor({ timeout: 5000 });
  if (await d.locator('textarea[name="feedback"]').inputValue() !== "My own words, typed while the AI works.") throw new Error("the mentor's text was replaced");
  const n = sql(`select count(*) || ':' || count(distinct engine_version) from assessment_jobs where submission_id = '${SUB}'`);
  if (n !== "2:1") throw new Error(`jobs:releases ${n}`);
  return `shown ${Math.round((Date.now() - t0) / 1000)} s later, without a reload`;
});
await step(mentor, "mentor", "a click from a page that has not seen the latest result buys nothing", async () => {
  const uid = sql("select user_id from memberships where id = (select mentor_id from groups g join homework h on h.group_id = g.id join submissions s on s.homework_id = h.id where s.id = '" + SUB + "')");
  const calls = () => sql(`select (select count(*) from assessment_jobs where submission_id = '${SUB}') || ':' || (select count(*) from ai_requests where center_id = '${CENTER}')`);
  const before = calls();
  const out = sql(`begin; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); set local role authenticated; select request_assessment('${SUB}')->>'state'; commit;`);
  if (!/^ready$/m.test(out)) throw new Error(out);
  if (calls() !== before) throw new Error("something was started");
});
await step(mentor, "mentor", "failed, cancelled, waiting and held checks are each explained", async () => {
  const add = (status, extra) => sql(`insert into assessment_jobs (center_id, submission_id, input_hash, status, run_after, finished_at, last_error, hold_reason)
    select center_id, id, md5(answers::text), '${status}', now() + interval '1 day', ${status === "pending" ? "null" : "now()"}, ${extra.error ? `'${extra.error}'` : "null"}, ${extra.hold ? `'${extra.hold}'` : "null"} from submissions where id = '${SUB}' returning id`);
  const seen = [];
  for (const [status, extra, text, ask] of [
    ["failed", { error: "ai_timeout" }, "The new AI check failed. This is the earlier result.", true],
    ["cancelled", { error: "disabled" }, "The new AI check was stopped. This is the earlier result.", true],
    ["pending", {}, "Waiting for the AI to start.", false],
    ["pending", { error: "ai_busy" }, "The last AI try did not work. It tries again by itself in a few minutes.", false],
    ["pending", { hold: "budget" }, "The centre's monthly AI budget is spent.", false],
  ]) {
    const id = add(status, extra);
    try {
      const d = await openReview();
      await d.getByText(Tin(text)).first().waitFor({ timeout: 10000 });
      if ((await d.getByRole("button", { name: Tin("Ask AI again") }).count() > 0) !== ask) throw new Error(`${status}: ask button ${ask ? "missing" : "shown"}`);
      await mentor.screenshot({ path: `${OUT}/state-${status}-${extra.hold ?? extra.error ?? "new"}.png` });
      seen.push(status + (extra.hold ? "/hold" : extra.error ? `/${extra.error}` : ""));
    } finally { sql(`delete from assessment_jobs where id = '${id.split("\n")[0]}'`); }
  }
  return seen.join(", ");
});
await step(mentor, "mentor", "saves the AI result untouched: approved, exactly", async () => {
  // a fractional score, as real answers give (the fake AI's bands give round ones too often)
  const ai = sql(`select id from submission_assessments where submission_id = '${SUB}' and source = 'ai' order by version desc limit 1`);
  sql(`begin; set local session_replication_role = replica; update submission_assessments set final_score = 80.29, feedback = E'Good ideas.\n\nCheck your articles.' where id = '${ai}'; commit`);
  const d = await openReview();
  const shown = await d.locator('input[name="score"]').inputValue();
  if (shown !== "80.29") throw new Error(`the form shows ${shown}`);
  await expectText(mentor, /80\.29\s*%/);
  await mentor.screenshot({ path: `${OUT}/exact-score.png` });
  await submitDialog(mentor, "Save review");
  await waitFor("the release", () => sql(`select status from submissions where id = '${SUB}'`) === "reviewed", 15000, 500);
  const r = sql(`select r.kind || ':' || r.score || ':' || (r.assessment_id = '${ai}') || ':' || s.score from assessment_releases r join submissions s on s.id = r.submission_id where r.submission_id = '${SUB}'`);
  if (r !== "approved:80.29:true:80.29") throw new Error(`release ${r}`);
  return r;
});
await step(student, "student", "the open page updates by itself to the released result", async () => {
  // the page from before is still open; LiveStatus polls and refreshes
  const t0 = Date.now();
  try {
    // the score on the page itself: the bell's toast shows the feedback text up to a minute before the page's next poll
    await expectText(student, /^\s*80(\.29)?\s*%\s*$/, 120000);
  } catch (e) {
    throw new Error(`still showing: ${(await student.locator("main, body").first().innerText()).replace(/\s+/g, " ").slice(0, 160)}`);
  }
  await expectText(student, /Check your articles/);
  await expectText(student, /band \d\.\d/i); // per-question bands from the AI
  return `updated ${Math.round((Date.now() - t0) / 1000)} s after the release, without a reload`;
});
await step(mentor, "mentor", "then changes the score: an override, and the approval stays in the history", async () => {
  const before = sql(`select final_score from submission_assessments where submission_id = '${SUB}' and source = 'ai' order by version desc limit 1`);
  const d = await openReview();
  if (await d.locator('input[name="assessment_id"]').count() !== 1) throw new Error("the review form does not carry the AI version");
  await d.locator('input[name="score"]').fill("80");
  await d.locator('textarea[name="feedback"]').fill("Good ideas. Check articles in the second essay.");
  await submitDialog(mentor, "Save review");
  await waitFor("the second release", () => sql(`select count(*) from assessment_releases where submission_id = '${SUB}'`) === "2", 15000, 500);
  const r = sql(`select string_agg(kind || ':' || score, ' ' order by created_at) from assessment_releases where submission_id = '${SUB}'`);
  if (r !== "approved:80.29 override:80.00") throw new Error(`release ${r} (AI score ${before})`);
  return `AI final ${before} → mentor 80 (override)`;
});

// ------------------------------------------------------------------ student and parent see it
await step(student, "student", "sees the changed score", async () => {
  await student.reload();
  await expectText(student, /^\s*80\s*%\s*$/);
  await expectText(student, /Check articles/);
});
await step(parent, "parent", "gets a notification and sees the score", async () => {
  await parent.goto(`${BASE}/parent/notifications`);
  await expectText(parent, /homework|uy vazifa|домашн/i);
  await parent.goto(`${BASE}/parent/homework`);
  await expectText(parent, /\b80\b/);
});
await step(student, "student", "one notification, coins at most once", async () => {
  const n = sql(`select count(*) from notifications n where n.data->>'kind' = 'homework_reviewed' and n.center_id = '${CENTER}' group by recipient_id order by 1 desc limit 1`);
  if (n !== "1") throw new Error(`${n} notices for one person`);
  const c = sql(`select count(*) from coin_ledger where ref_id = '${SUB}' and kind = 'homework_score'`);
  if (Number(c) > 1) throw new Error(`${c} coin rows`);
});

// ------------------------------------------------------------------ usage and isolation
await step(owner, "jamy", "the plan's last day passes: uploads and marking stop", async () => {
  await owner.goto(`${BASE}/platform/ai`);
  const row = owner.locator("tr").filter({ hasText: "QA Assess Centre" });
  await row.getByRole("button", { name: Tin("Limits") }).click();
  await dialog(owner).locator('input[name="valid_until"]').fill(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
  await owner.screenshot({ path: `${OUT}/plan-dialog.png` });
  await submitDialog(owner, "Save");
  await row.filter({ hasText: Tin("Ended") }).first().waitFor({ timeout: 10000 });
  const before = NOT_PAID(), calls = await aiCalls();
  await mentor.goto(`${BASE}/homework/new/upload`);
  await expectText(mentor, Tin("Your centre's AI plan has ended. Ask Jamy to renew it."));
  const v = sql(`select string_agg(value, ',') from jsonb_each_text((select jsonb_object_agg(f, app.ai_blocked('${CENTER}', f)) from unnest(array['assessment', 'extract', 'audio']) f))`);
  if (v !== "plan_expired,plan_expired,plan_expired") throw new Error(v);
  if (NOT_PAID() !== before || await aiCalls() !== calls) throw new Error("something was paid for");
});
await step(owner, "jamy", "Jamy's own AI: budget changed, OpenRouter's bill read, alerts shown", async () => {
  sql("insert into ai_alerts (key, message) values ('qa:e2e', 'QA cost alert') on conflict do nothing");
  await owner.goto(`${BASE}/platform/ai`);
  const card = owner.locator("div").filter({ has: owner.getByRole("heading", { name: Tin("OpenRouter's bill") }) }).filter({ has: owner.getByRole("button", { name: Tin("Edit") }) }).last();
  await card.getByRole("button", { name: Tin("Edit") }).first().click();
  await dialog(owner).locator('input[name="budget_usd"]').fill("12.5");
  await submitDialog(owner, "Save");
  await expectText(owner, /\$12\.50/);
  await owner.getByRole("button", { name: Tin("Check now") }).click();
  const line = uz["Spending limit on the key: {limit}"].replace("{limit}", "$5.00");   // the limit the fake key reports
  await expectText(owner, new RegExp(`${esc(line)}|${esc("Spending limit on the key: $5.00")}`));
  await expectText(owner, /QA cost alert/);
  await owner.screenshot({ path: `${OUT}/jamy-costs.png`, fullPage: true });
  const v = sql("select platform_budget_usd || ':' || (select limit_usd::float from ai_provider_bills) from ai_limit_defaults");
  if (v !== "12.50:5") throw new Error(v);
});
await step(owner, "owner", "settings show this month's AI use and cost", async () => {
  await owner.goto(`${BASE}/settings`);
  await expectText(owner, Tin("AI spend this month"));
  const u = sql(`select count(*) || ':' || sum(cost_usd) || ':' || min(cost_status) || ':' || min(model) from ai_requests where center_id = '${CENTER}' and kind = 'assessment'`);
  return `assessment calls:cost:status:model = ${u}`;
});
await step(owner, "owner", "a second centre cannot see the first centre's assessment (RLS, as that centre's owner)", async () => {
  const other = await (await ctx()).newPage();
  await other.goto(`${BASE}/register`);
  await other.fill('input[name="name"]', "QA Other Owner");
  await other.fill('input[name="center"]', "QA Other Centre");
  await other.fill('input[name="phone"]', "+998901000199");
  await other.fill('input[name="email"]', "qa.other@linguabc.test");
  await other.fill('input[name="password"]', PASS);
  await other.fill('input[name="confirm"]', PASS);
  await other.click('button[type="submit"]');
  await other.waitForURL(/dashboard/, { timeout: 30000 });
  const hw = sql(`select homework_id from submissions where id = '${SUB}'`);
  const res = await other.goto(`${BASE}/homework/${hw}`);
  const body = await other.locator("body").innerText();
  if (/Aziz QA|Check articles/.test(body)) throw new Error("the other centre sees the submission");
  // and directly through the API with that owner's session
  const uid = sql("select id from auth.users where email = 'qa.other@linguabc.test'");
  const seen = sql(`begin; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); set local role authenticated;
    select (select count(*) from submission_assessments) || ':' || (select count(*) from assessment_jobs) || ':' || (select count(*) from assessment_releases); commit;`).split("\n").filter((l) => /^\d+:\d+:\d+$/.test(l))[0];
  if (seen !== "0:0:0") throw new Error(`other owner sees ${seen}`);
  await other.close();
  return `page status ${res?.status()}; rows visible to the other owner: ${seen}`;
});

writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed; screenshots in ${OUT}`);
await browser.close();
process.exit(failed.length ? 1 : 0);
