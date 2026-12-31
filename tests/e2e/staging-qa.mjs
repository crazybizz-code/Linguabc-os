// The regression walk for STAGING (docs/STAGING-RELEASE-PLAN.md), after every
// app deployment and every database step. Also runs on the local stack.
//   export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… SUPABASE_SECRET_KEY=…   (staging's)
//   QA_BASE=https://staging.jamy.space QA_APP=B node --no-warnings tests/e2e/staging-qa.mjs
// QA_APP: B = the base release, C = the AI protection app.
//
// It makes two centres of its own (qa-staging-…) and touches no other row. The
// secret key makes the two owners' accounts (staging confirms e-mail
// addresses; nothing is mailed) and reads counts; everything else is done as
// the people themselves. The centres get NO AI plan, so no page can start a
// paid call, and it presses no recording button for the examiner's voice.
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { at, centreDay } from "./dates.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, APP = process.env.QA_APP;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const target = LOCAL.test(BASE) && LOCAL.test(API) ? "local" : BASE === "https://staging.jamy.space" && API === "https://lgpxwpbaygwlaakajofb.supabase.co" ? "staging" : null;
if (!target) throw new Error("the local stack or staging only, app and database of the same one");
if (!["B", "C"].includes(APP) || !KEY || !process.env.SUPABASE_SECRET_KEY) throw new Error("set QA_APP=B or C, and the three Supabase variables");
const RUN = String(Math.floor(Date.now() / 1000)).slice(-6), OUT = process.env.QA_OUT ?? `release-out/qa-${target}-${APP}-${RUN}`; mkdirSync(OUT, { recursive: true });
const PASS = `Qa-${crypto.randomUUID()}`;
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const phoneOf = (n) => `+9989${n}${RUN}`, mailOf = (phone) => `p${phone.replace(/\D/g, "")}@phone.linguabc.xyz`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const forms = (en) => [en, uz[en], ru[en]].filter(Boolean).map((s) => esc(s).replace(/\\\{\w+\\\}/g, ".+")).join("|");
const T = (en) => new RegExp(forms(en), "i"), Exactly = (en) => new RegExp(`^\\s*(${forms(en)})\\s*$`, "i");
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const ok = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
const see = (p, t, ms = 15000) => p.getByText(typeof t === "string" ? T(t) : t).first().waitFor({ timeout: ms });
const until = async (f, what, n = 40) => { for (let i = 0; i < n; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } throw new Error(`timed out: ${what}`); };
const dialog = (p) => p.locator("dialog[open]").last();

const results = [], errors = []; let shot = 0;
async function step(page, area, name, fn) {
  const t0 = Date.now(); let r = { area, name, ok: true };
  try { const note = await fn(); if (note) r.note = note; } catch (e) { r = { area, name, ok: false, error: String(e.message ?? e).replace(/\s+/g, " ").slice(0, 400) }; }
  results.push({ ...r, ms: Date.now() - t0 }); console.log(`${r.ok ? "PASS" : "FAIL"}  [${area}] ${name}${r.note ? ` - ${r.note}` : ""}${r.error ? `: ${r.error}` : ""}`);
  await page?.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${area}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}.png`, fullPage: true }).catch(() => {});
}
/** What everything after it needs: without it there is nothing to go on with. */
async function must(...a) { await step(...a); if (!results.at(-1).ok) await finish(); }
async function finish() {
  if (errors.length) { results.push({ area: "all", name: "no errors in the browser", ok: false, error: [...new Set(errors)].slice(0, 5).join(" | ").slice(0, 600) }); console.log("FAIL  browser errors:", results.at(-1).error); }
  const bad = results.filter((r) => !r.ok).length;
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ target, app: APP, at: new Date().toISOString(), centres: [`QA staging ${RUN} A`, `QA staging ${RUN} B`], passed: results.length - bad, failed: bad, results }, null, 2));
  await browser.close(); console.log(bad ? `${bad} of ${results.length} FAILED (${OUT})` : `ALL ${results.length} PASSED (${OUT})`); process.exit(bad ? 1 : 0);
}

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
async function open(mobile = false) {
  const c = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["microphone"] } : { viewport: { width: 1360, height: 900 } });
  const p = await c.newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => errors.push(`${new URL(p.url()).pathname}: ${e.message}`));
  p.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(BASE)) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  return p;
}
async function api(email) { const c = createClient(API, KEY, { auth: { persistSession: false } }); ok(await c.auth.signInWithPassword({ email, password: PASS }), email); return c; }
async function ownerOf(x, digit) {
  const email = `qa.staging.${RUN}.${x.toLowerCase()}@linguabc.test`, center = `QA staging ${RUN} ${x}`;
  ok(await service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name: `QA Owner ${x}`, phone: phoneOf(digit), pending_center: center } }), "account");
  const p = await open(); await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', email); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL(/dashboard/, { timeout: 30000 });
  const id = await until(async () => (await service.from("centers").select("id").eq("name", center).maybeSingle()).data?.id, "the centre");
  return { page: p, email, id, api: await api(email) };
}
async function join(who, link, name, digit, mobile) {
  const p = await open(mobile);
  await must(p, who, "joins with the invitation, by phone number", async () => {
    await p.goto(link); const f = async (n, v) => { const el = p.locator(`input[name="${n}"]`); if (await el.count()) await el.fill(v); };
    await f("full_name", name); await f("phone", phoneOf(digit)); await f("email", ""); await f("password", PASS); await f("confirm", PASS);
    await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/join/.test(u.pathname), { timeout: 30000 });
    await p.waitForURL((u) => u.pathname !== "/", { timeout: 30000 }); const at = new URL(p.url()).pathname; if (/login|notice/.test(p.url())) throw new Error(`landed on ${at}`); return `lands on ${at}`;
  });
  return { page: p, api: results.at(-1).ok ? await api(mailOf(phoneOf(digit))) : null };
}
const linkIn = async (p) => { await until(async () => /join\?code=/.test(await dialog(p).innerText() + await dialog(p).locator("input").evaluateAll((x) => x.map((i) => i.value).join(" "))), "the link", 20);
  const [, origin, path] = `${await dialog(p).innerText()} ${await dialog(p).locator("input").evaluateAll((x) => x.map((i) => i.value).join(" "))}`.match(/(https?:\/\/[^\s/]+)(\/join\?code=\w+)/);
  same(origin, BASE, "the invitation leads to"); return path; };

// ------------------------------------------------------------ two centres, every role
let A, B; const links = {}, G = "QA group";
await must(null, "owner", "two new centres; each owner lands on the overview", async () => { [A, B] = await Promise.all([ownerOf("A", "11"), ownerOf("B", "12")]); });
const owner = A.page;
await must(owner, "owner", "branch and course", async () => {
  await owner.goto(`${BASE}/branches`); await owner.getByRole("button", { name: T("Add branch") }).first().click();
  await dialog(owner).locator('input[name="name"]').fill("Chilonzor"); await dialog(owner).locator('input[name="address"]').fill("Chilonzor 1"); await dialog(owner).getByRole("button", { name: Exactly("Add branch") }).click(); await see(owner, /Chilonzor/);
  await owner.goto(`${BASE}/groups?tab=courses`); await owner.getByRole("button", { name: T("Create course") }).first().click();
  await dialog(owner).locator('input[name="name"]').fill("QA course"); await dialog(owner).locator('input[name="default_monthly_fee"]').fill("800000"); await dialog(owner).getByRole("button", { name: Exactly("Create course") }).click();
  await until(async () => (await service.from("courses").select("id").eq("center_id", A.id).maybeSingle()).data, "the course");
});
for (const [role, label] of [["admin", "Administrator"], ["academic_manager", "Academic Manager"], ["mentor", "Mentor"]]) await must(owner, "owner", `invites: ${role}`, async () => {
  await owner.goto(`${BASE}/staff`); await owner.getByRole("button", { name: T("Invite staff") }).first().click(); const d = dialog(owner), f = d.locator('[name="role"]');
  if (await f.count() && await f.first().evaluate((e) => e.tagName) === "SELECT") await f.first().selectOption(role);
  const b = d.locator("button").filter({ hasText: T(label) }); if (await b.count()) await b.first().click();
  await d.locator('input[name="full_name"]').fill(`QA ${role}`); await d.getByRole("button", { name: Exactly("Create invitation") }).click();
  links[role] = BASE + await linkIn(owner);
});
const admin = await join("admin", links.admin, "QA Admin", "13"), am = await join("academic_manager", links.academic_manager, "QA Academic", "14"), mentor = await join("mentor", links.mentor, "QA Mentor", "15");
await must(admin.page, "admin", "a group with a mentor and lessons since last week", async () => {
  const p = admin.page; await p.goto(`${BASE}/groups`); await p.getByRole("button", { name: T("Create group") }).first().click(); const d = dialog(p);
  await d.locator('input[name="name"]').fill(G); const m = d.locator('select[name="mentor_id"]'), o = await m.locator("option").allInnerTexts(); await m.selectOption({ index: o.findIndex((x) => /QA mentor/i.test(x)) });
  await d.locator('[name="room"]').fill("101"); await d.locator('input[name="start_date"]').fill(centreDay(-6)); for (const n of ["Tue", "Thu", "Sat", "Sun"]) await d.getByRole("button", { name: Exactly(n) }).click();
  await d.locator('input[name="start_time"]').fill("10:00"); await d.locator('input[name="end_time"]').fill("11:00"); await d.getByRole("button", { name: Exactly("Create group") }).click();
  const g = await until(async () => (await service.from("groups").select("id").eq("center_id", A.id).maybeSingle()).data, "the group"); A.group = g.id;
});
await must(admin.page, "admin", "a student with a parent, enrolled", async () => {
  const p = admin.page; await p.goto(`${BASE}/students`); await p.getByRole("button", { name: T("Add student") }).first().click(); const d = dialog(p);
  const fill = async (l, v) => { const e = d.getByLabel(T(l)); if (await e.count()) await e.first().fill(v); };
  for (let i = 0; i < 6; i++) {
    await fill("Full name", "Aziz QA"); await fill("Phone", phoneOf("16")); await fill("Parent or guardian name", "Karim QA"); await fill("Parent phone", phoneOf("17"));
    const g = d.getByLabel(T("Group")); if (await g.count()) { const k = (await g.locator("option").allInnerTexts()).findIndex((x) => x.includes(G)); if (k >= 0) await g.selectOption({ index: k }); }
    const next = d.getByRole("button", { name: Exactly("Continue") }); if (await next.count() && await next.isEnabled()) await next.click(); else break;
  }
  await d.locator('button[type="submit"]').last().click(); await see(d, new RegExp(G)); await d.getByRole("button", { name: Exactly("Done") }).click();
  A.student = (await service.from("students").select("id").eq("center_id", A.id).single()).data.id;
  // The desk enrols from today; yesterday's lesson lists only who had joined by then, so in this throwaway centre the student joined with the group.
  const { error } = await service.from("enrollments").update({ start_date: centreDay(-6) }).eq("center_id", A.id).eq("student_id", A.student); if (error) throw new Error(error.message);
});
for (const [who, label] of [["student", "Invite student"], ["parent", "Invite parent"]]) await must(admin.page, "admin", `invites the ${who}`, async () => {
  const p = admin.page; await p.goto(`${BASE}/students/${A.student}`); await p.getByRole("button", { name: T(label) }).first().click(); links[who] = BASE + await linkIn(p);
});
const student = await join("student", links.student, "Aziz QA", "16", true), parent = await join("parent", links.parent, "Karim QA", "17", true);

// ------------------------------------------------------------ money, attendance, homework
await step(admin.page, "admin", "a partial payment with a receipt; too much is refused", async () => {
  const p = admin.page;
  // the month of the first invoice as the database made it: the page opens on the centre's current month
  const { period } = (await service.from("invoices").select("period").eq("center_id", A.id).single()).data;
  const pay = async (sum) => { await p.goto(`${BASE}/payments?month=${period}`); await p.getByRole("button", { name: Exactly("Record") }).first().click(); const d = dialog(p); await d.locator('input[name="amount"]').fill(sum);
    const m = d.locator('[name="method"]').first(); if (await m.count() && await m.evaluate((e) => e.tagName) === "SELECT") await m.selectOption("cash"); else await d.getByText(Exactly("Cash")).first().click(); await d.locator('button[type="submit"]').last().click(); return d; };
  await pay("300000"); await until(async () => (await service.from("payments").select("amount").eq("center_id", A.id)).data?.length === 1, "the payment");
  await see(await pay("99000000"), /more than what is owed/i); same((await service.from("payments").select("amount").eq("center_id", A.id)).data.map((x) => Number(x.amount)), [300000], "payments");
});
await step(mentor.page, "mentor", "marks attendance", async () => {
  // yesterday's lesson at 10:00, over at whatever hour this runs
  const lesson = (await service.from("lessons").select("id").eq("group_id", A.group).eq("starts_at", at(centreDay(-1), "10:00")).single()).data.id;
  const p = mentor.page; await p.goto(`${BASE}/attendance`); await p.locator(`a[href="/attendance/${lesson}"]`).first().click(); await see(p, /Aziz QA/);
  await p.getByRole("button", { name: Exactly("Absent") }).first().click(); await p.getByRole("button", { name: T("Save attendance") }).click(); await see(p, Exactly("Saved"));
});
async function homework(p, url) {
  await p.goto(url); await p.getByRole("button", { name: T("Set as homework") }).first().click(); const d = dialog(p), g = d.locator('select[name="group_id"]');
  await g.selectOption({ index: (await g.locator("option").allInnerTexts()).findIndex((x) => x.includes(G)) }); await d.getByRole("button", { name: Exactly("Assign") }).click();
  return (await until(async () => (await service.from("homework").select("id").eq("assignment_id", url.split("/").pop()).maybeSingle()).data, "the homework")).id;
}
async function approve(url) { await am.page.goto(url); await am.page.getByRole("button", { name: Exactly("Approve") }).click(); await see(am.page, Exactly("Approved")); }
const submission = async (hw) => (await service.from("submissions").select("id, status, score, answers").eq("homework_id", hw).maybeSingle()).data;
const saved = async (p) => { await p.waitForURL(/\/homework\/assignments\/[0-9a-f-]{36}/); return p.url(); };
await step(mentor.page, "homework", "by hand: written, only the academic manager approves, done, marked by the database", async () => {
  const p = mentor.page; await p.goto(`${BASE}/homework/new/write`); await p.locator('input[maxlength="200"]').first().fill("QA by hand"); await p.locator('textarea[maxlength="2000"]').first().fill("Which city is the capital of Uzbekistan?");
  const rows = p.locator('input[type="radio"]'); for (let i = 0; i < await rows.count(); i++) await rows.nth(i).locator("xpath=..").locator('input[maxlength="500"]').fill(["Tashkent", "Bukhara", "Khiva", "Nukus"][i] ?? `Option ${i}`);
  await rows.first().check(); await p.getByRole("button", { name: T("Save assignment") }).click(); const url = await saved(p);
  for (const x of [admin.page, owner]) { await x.goto(url); await see(x, "Waiting for approval"); if (await x.getByRole("button", { name: Exactly("Approve") }).count()) throw new Error("somebody else sees Approve"); }
  await approve(url); const hw = await homework(p, url), s = student.page;
  await s.goto(`${BASE}/student/homework/${hw}`); if (JSON.stringify((await student.api.from("assignment_keys").select("*")).data ?? []) !== "[]") throw new Error("the student can read the answer key");
  await s.locator("button, label, [role=radio]").filter({ hasText: /Tashkent/ }).first().click(); await s.getByRole("button", { name: Exactly("Submit") }).click(); await s.getByRole("button", { name: T("Confirm submit") }).click(); await see(s, /100\s*%|1\s*\/\s*1/);
});

// ------------------------------------------------------------ exams with nobody but the mentor marking
async function exam(kind, title, fill) {
  const p = mentor.page; await p.goto(`${BASE}/homework/new/exam?kind=${kind}`); const label = (en) => p.getByLabel(T(en)).first(); await p.getByLabel(Exactly("Title")).first().fill(title); await fill(label, p);
  await p.getByRole("button", { name: T("Save test") }).click(); const url = await saved(p); await approve(url); return homework(p, url);
}
async function mark(hw, criteria, band, words) {
  const p = mentor.page; await p.goto(`${BASE}/homework/${hw}`); await p.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click(); const d = dialog(p); await d.locator('input[name="score"]').waitFor();
  if (APP === "C") { const s = d.locator("details select"); await s.first().waitFor({ state: "attached" }); same(await s.count(), criteria.length, "criteria"); for (const [i, v] of criteria.entries()) await s.nth(i).selectOption(v); await d.getByRole("button", { name: T("Use these marks") }).click(); same(await d.locator('input[name="band"]').inputValue(), band, "band"); }
  else await d.locator('input[name="score"]').fill("70");
  const f = d.locator('textarea[name="feedback"]'); await f.fill(`${await f.inputValue()}\n${words}`); return { d, done: async () => { await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached" }); } };
}
let spoken;
await step(student.page, "phone", "a writing test on a phone, marked by the mentor, seen by the student", async () => {
  const hw = await exam("writing", "QA writing", async (label, p) => { await p.getByRole("textbox", { name: Exactly("Task 1") }).first().fill("The table shows visitors to two cities. Write at least 150 words."); await p.getByRole("textbox", { name: Exactly("Task 2") }).first().fill("Is tourism good for a city? Write at least 250 words."); });
  const s = student.page; await s.goto(`${BASE}/exam/homework/${hw}`); await s.getByRole("button", { name: T("Start the test") }).click();
  for (const n of [0, 1]) { await s.getByRole("tab").nth(n).click(); await s.locator("textarea").first().fill(`Tourism brings money and work to a city. Task ${n + 1}. `.repeat(30)); await s.waitForTimeout(300); }
  await s.getByRole("button", { name: Exactly("Hand in") }).click(); await s.getByRole("button", { name: Exactly("Hand in") }).last().click(); await until(async () => (await submission(hw))?.status === "submitted", "handing in");
  await (await mark(hw, ["5", "5", "5", "5", "6.5", "6.5", "6.5", "6.5"], "6", "Plan before you write.")).done(); await s.goto(`${BASE}/student/homework/${hw}`); await see(s, /Plan before you write/);
});
await step(student.page, "phone", "a speaking test on a phone: microphone, every answer recorded, handed in", async () => {
  const own = ["Do you travel much?", "Describe a place you like.", ...(APP === "C" ? ["Would you go there again?"] : []), "Why do people travel?", ...(APP === "C" ? ["Can you give me an example?"] : [])];
  const hw = await exam("speaking", "QA speaking", async (label) => {
    await label("Part 1: questions about the student").fill(own[0]); await label("Part 2: the card").fill("Describe a place you like.\nYou should say:\n- where it is"); await label("Part 3: discussion questions").fill("Why do people travel?");
    if (APP === "C") { await label("Follow-up after the card").fill(own[2]); await label("Part 3 follow-ups").fill(own[4]); }
  });
  const s = student.page, heard = []; await s.goto(`${BASE}/exam/homework/${hw}`); await s.getByRole("button", { name: T("Check my microphone") }).click(); await s.getByRole("button", { name: T("Start the test") }).click();
  for (let n = 0; n < own.length; n++) {
    const end = s.getByRole("button", { name: T("Finish answer") }), ready = s.getByRole("button", { name: T("I am ready") }); await end.or(ready).first().waitFor({ timeout: 40000 }); if (await ready.count()) { await ready.click(); await end.waitFor(); }
    const show = s.getByRole("button", { name: T("Show the question") }); if (await show.count()) await show.click(); if (APP === "C") heard.push((await s.locator('[aria-live="polite"]').innerText()).split("\n")[0]);
    await s.waitForTimeout(2500); await end.click(); await end.waitFor({ state: "detached" });
  }
  const sub = await until(async () => { const x = await submission(hw); return x?.status === "submitted" && x; }, "handing in"); if (APP === "C") same(heard, own, "questions");
  const files = Object.values(sub.answers).filter((x) => typeof x === "string" && /\.(webm|m4a|mp4|ogg|wav)$/.test(x)); same(files.length, own.length, "recordings"); spoken = { hw, files }; return `${files.length} recordings`;
});
await step(mentor.page, "mentor", "hears every recording, marks it; no AI mark is offered or made", async () => {
  const { d, done } = await mark(spoken.hw, ["6.5", "6", "6.5", "7"], "6.5", "Speak a little more slowly."); same(await d.locator("audio").count(), spoken.files.length, "players");
  const audio = await mentor.api.storage.from("speaking-answers").download(spoken.files[0]); ok(audio, "recording"); if (audio.data.size < 1000) throw new Error("an empty recording");
  if (APP === "C") same(await d.getByRole("button", { name: T("Mark with AI") }).count(), 0, "AI button"); await done(); await student.page.goto(`${BASE}/student/homework/${spoken.hw}`); await see(student.page, /Speak a little more slowly/);
});

// ------------------------------------------------------------ the public lead form (0089)
if ((await service.from("lead_forms").select("center_id").limit(1)).error) { results.push({ area: "leads", name: "NOT CHECKED: 0089 is not applied yet", ok: true }); console.log("SKIP  [leads] 0089 is not applied yet"); }
else await step(owner, "leads", "the public link: a visitor leaves a contact, the centre sees it; switched off, the page is gone", async () => {
  const box = async () => { await owner.goto(`${BASE}/leads`); await owner.getByRole("button", { name: T("Lead link") }).click(); return dialog(owner); };
  let d = await box(); await d.locator('input[name="enabled"]').check(); await d.locator('button[type="submit"]').click(); const a = d.locator('a[target="_blank"]'); await a.waitFor(); const url = (await a.getAttribute("href")).replace(/^https?:\/\/[^/]+/, BASE);
  const v = await open(true); await v.goto(`${url}?s=instagram`); await v.fill('input[name="name"]', "Laylo Karimova"); await v.fill('input[name="phone"]', phoneOf("18")); await v.click('button[type="submit"]'); await see(v, "20 tadan 1-savol");
  await owner.goto(`${BASE}/leads`); await see(owner, /Laylo Karimova/); d = await box(); await d.locator('input[name="enabled"]').uncheck(); await d.locator('button[type="submit"]').click(); await d.locator('a[target="_blank"]').waitFor({ state: "detached" }); same((await v.goto(url)).status(), 404, "the page when switched off");
});

// ------------------------------------------------------------ AI costs nothing here
await step(mentor.page, "budget", "a centre without a plan: pages explain it, and the database refuses every kind of paid request", async () => {
  for (const x of ["ai", "upload"]) { await mentor.page.goto(`${BASE}/homework/new/${x}`); await see(mentor.page, "Your centre has no AI plan yet. Ask Jamy to add one."); }
  const refused = async (c, fn, args, who) => { const r = await c.rpc(fn, args); if (!r.error) throw new Error(`${who} may call ${fn}`); return r.error.message; };
  for (const [who, c] of [["mentor", mentor.api], ["owner", A.api], ["student", student.api], ["another centre", B.api]]) for (const p_kind of ["generate", "extract", "audio"]) {
    const m = await refused(c, "claim_ai_request", { p_center: A.id, p_kind, p_model: "x/y", p_max_input: 10, p_max_output: 10, p_cost_reported: true }, who); if (/Could not find/.test(m)) throw new Error(m);
  }
  if (APP === "C") for (const c of [mentor.api, A.api]) for (const [f, a] of [["set_ai_total", { p_cap_usd: 1000, p_period: "total" }], ["ai_total", {}], ["claim_calibration_ai", { p_model: "x/y", p_max_input: 1, p_max_output: 1 }]]) await refused(c, f, a, "a centre");
});
await step(null, "budget", "nothing was paid for, and no answer was marked by AI", async () => {
  for (const c of [A.id, B.id]) {
    same(ok(await service.from("ai_requests").select("id", { count: "exact", head: true }).eq("center_id", c), "ai_requests").count, 0, "paid requests");
    // a hand-in may wait in the queue; without a plan nothing takes it, and the mentor's mark cancels it
    same(ok(await service.from("assessment_jobs").select("status, attempts").eq("center_id", c), "jobs").data.filter((j) => j.attempts || !["pending", "cancelled"].includes(j.status)), [], "started jobs");
  }
});

// ------------------------------------------------------------ who may see what
const path = (p) => new URL(p.url()).pathname;
const CLOSED = [[owner, "owner", ["/today", "/homework/new", "/homework/new/ai", "/platform", "/platform/ai"]], [admin.page, "admin", ["/finance", "/ai-usage", "/homework/new", "/today", "/platform", "/platform/ai"]],
  [am.page, "academic_manager", ["/payments", "/finance", "/leads", "/ai-usage", "/reports", "/platform"]], [mentor.page, "mentor", ["/dashboard", "/payments", "/finance", "/academic", "/staff", "/leads", "/ai-usage", "/platform"]],
  [student.page, "student", ["/dashboard", "/today", "/payments", "/staff", "/platform"]], [parent.page, "parent", ["/dashboard", "/today", "/payments", "/staff", "/platform"]]];
await Promise.all(CLOSED.map(([p, who, paths]) => step(p, who, "every page of the menu opens; the others stay closed", async () => {
  await p.goto(`${BASE}/`); await p.waitForURL((u) => u.pathname !== "/"); await p.waitForLoadState("networkidle").catch(() => {});
  const menu = [...new Set(await p.locator('aside a[href^="/"], nav a[href^="/"]').evaluateAll((x) => x.map((a) => a.getAttribute("href"))))]; if (menu.length < 3) throw new Error(`only ${menu.length} links`);
  for (const h of menu) { const r = await p.goto(`${BASE}${h}`); if (r.status() !== 200 || path(p) !== h.split("?")[0]) throw new Error(`${h}: ${r.status()} at ${path(p)}`); }
  for (const h of paths) { const r = await p.goto(`${BASE}${h}`); await p.waitForURL((u) => u.pathname !== h, { timeout: r.status() === 404 ? 1 : 15000 }).catch(() => {}); if (path(p) === h && r.status() !== 404) throw new Error(`${h} opened`); }
  return `${menu.length} pages, ${paths.length} closed`;
})));

// Every table there is (from the migrations), as every kind of outsider.
const tables = [...new Set(readdirSync("supabase/migrations").flatMap((f) => [...readFileSync(`supabase/migrations/${f}`, "utf8").matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map((m) => m[1])))];
await step(null, "isolation", "another centre, and a visitor, read no row of this centre in any table", async () => {
  const anon = createClient(API, KEY, { auth: { persistSession: false } }); let withRows = 0, asked = 0; const leaks = [];
  await Promise.all(tables.map(async (t) => {
    const real = await service.from(t).select("center_id", { count: "exact" }).eq("center_id", A.id).limit(1); if (real.error) return; asked++; if (real.count) withRows++;
    for (const [who, c] of [["the other owner", B.api], ["a visitor", anon]]) { const r = await c.from(t).select("center_id").eq("center_id", A.id).limit(1); if (r.data?.length) leaks.push(`${who} reads ${t}`); }
  }));
  if (leaks.length) throw new Error(leaks.join(", ")); if (withRows < 15) throw new Error(`only ${withRows} tables have rows to hide`); return `${asked} tables, ${withRows} with rows`;
});
await step(B.page, "isolation", "the other owner opens no page, file or invitation of this centre, and changes nothing", async () => {
  for (const u of [`/students/${A.student}`, `/groups/${A.group}`]) { await B.page.goto(`${BASE}${u}`); await B.page.waitForLoadState("networkidle").catch(() => {}); if (/Aziz QA|QA group/.test(await B.page.locator("body").innerText())) throw new Error(`${u} is shown`); }
  for (const f of spoken?.files ?? []) if ((await B.api.storage.from("speaking-answers").download(f)).data) throw new Error("a recording can be downloaded");
  for (const [t, set, id] of [["students", { full_name: "Changed" }, A.student], ["groups", { name: "Changed" }, A.group], ["centers", { name: "Changed" }, A.id]]) if ((await B.api.from(t).update(set).eq("id", id).select()).data?.length) throw new Error(`${t} was changed`);
  if (!(await B.api.from("groups").insert({ center_id: A.id, name: "Intruder" })).error) throw new Error("a group was added");
  if (!(await B.api.rpc("record_payment", { p_student: A.student, p_amount: 1, p_method: "cash" })).error) throw new Error("a payment was recorded");
  same((await service.from("students").select("full_name").eq("center_id", A.id)).data, [{ full_name: "Aziz QA" }], "the student");
});
await step(null, "permissions", "in the same centre: a student and a parent read no staff or money rows, a mentor no money", async () => {
  const none = async (who, c, list) => { for (const t of list) { const n = (await c.from(t).select("center_id").eq("center_id", A.id).limit(1)).data?.length; if (n) throw new Error(`${who} reads ${t}`); } };
  await none("a student", student.api, ["expenses", "leads", "payslips", "pay_rules", "audit_log", "ai_requests", "assignment_keys", "center_ai_limits"]); await none("a parent", parent.api, ["expenses", "leads", "payslips", "audit_log", "ai_requests", "assignment_keys"]);
  await none("a mentor", mentor.api, ["payments", "expenses", "leads"]); same((await parent.api.from("students").select("id")).data?.map((x) => x.id), [A.student], "the parent's children");
});
await finish();
