// Signed-in QA of the speaking test as it launches: LOCAL stack only, after
// tests/e2e/assessment-qa.mjs (it signs in as those people), a fake AI and a
// fake voice (fake-ai.mjs), and Chromium's own fake microphone.
//   the author writes a test with follow-ups -> it is approved -> the examiner
//   is recorded -> two students' worth of taking it (AI follow-ups off, then
//   on) -> the AI marks nothing -> the mentor marks by the criteria -> the
//   student sees the mark -> a Jamy admin's switches
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/speaking-qa.mjs
// QA_NO_AI=1, with the app started without AI_STUDENT_PRIVACY: as it launches. Then a
// writing test marked by the mentor takes the place of the AI follow-ups.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.QA_BASE ?? "http://localhost:3100", FAKE = process.env.QA_FAKE_AI ?? "http://127.0.0.1:54399";
const DB_URL = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
for (const u of [BASE, DB_URL.replace(/^postgresql:\/\/[^@]*@/, "http://")]) if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(`${u}/`)) throw new Error("local stack only");
const RUN = Date.now();   // questions of this run: recorded for the first time, also when it is run again
const OUT = process.env.QA_SHOTS ?? "/tmp/lg-speaking-qa"; mkdirSync(OUT, { recursive: true });
const sql = (q) => execFileSync("psql", [DB_URL, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const PASS = "Qa-pass-12345", CENTRE = "QA Assess Centre", MAIL = (who) => `qa.${who}@linguabc.test`;
const fake = async () => (await fetch(`${FAKE}/calls`)).json();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const forms = (en) => [en, uz[en], ru[en]].filter(Boolean).map((s) => esc(s).replace(/\\\{\w+\\\}/g, ".+")).join("|");
const T = (en) => new RegExp(forms(en), "i"), Exactly = (en) => new RegExp(`^\\s*(${forms(en)})\\s*$`, "i");
let bad = 0, shot = 0;
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const see = (p, en, ms = 15000) => p.getByText(typeof en === "string" ? T(en) : en).first().waitFor({ timeout: ms });
async function step(page, name, fn) {
  try { const note = await fn(); console.log(`PASS  ${name}${note ? ` — ${note}` : ""}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).slice(0, 400)}`); }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}.png`, fullPage: true }).catch(() => {});
}

const CENTER = sql(`select id from centers where name = '${CENTRE}'`);
sql(`update center_ai_limits set features = '{assessment,generate,extract,audio}', no_budget_cap = true, monthly_budget_usd = null, valid_until = null where center_id = '${CENTER}';
     update app.ai_total set cap_usd = 30, speaking_on = false, followups_on = false; update ai_requests set created_at = created_at - interval '3 hours'`);
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
async function signIn(who, mobile) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["microphone"] } : { viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(20000);
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', MAIL(who)); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  return p;
}
const [mentor, am, student, jamy] = await Promise.all([signIn("mentor"), signIn("am"), signIn("student", true), signIn("owner")]);

const OWN = [`Do you travel much in ${RUN}?`, "Describe a place you like.", "Would you go there again?", "Why do people travel?", "Can you give me an example?"];
const AI = "What did you enjoy most about the place you described?";

/** Writes a short test, has it approved, and gives it to the group. */
async function make(title) {
  await mentor.goto(`${BASE}/homework/new/exam?kind=speaking`);
  const label = (en) => mentor.getByLabel(T(en)).first();
  await label("Title").fill(title);
  await label("Part 1: questions about the student").fill(OWN[0]);
  await label("Part 2: the card").fill("Describe a place you like.\nYou should say:\n- where it is");
  await label("Follow-up after the card").fill("Would you go there again?");
  await label("Part 3: discussion questions").fill("Why do people travel?");
  await label("Part 3 follow-ups").fill("Can you give me an example?");
  await mentor.screenshot({ path: `${OUT}/form.png`, fullPage: true });
  await mentor.getByRole("button", { name: T("Save test") }).click();
  await mentor.waitForURL(/\/homework\/assignments\/[0-9a-f-]{36}/, { timeout: 20000 });
  const url = mentor.url();
  if (!first) await see(mentor, "It can be recorded once the test is approved.");
  await am.goto(url); await am.getByRole("button", { name: Exactly("Approve") }).click(); await am.getByText(Exactly("Approved")).first().waitFor();
  await mentor.goto(url);
  return url;
}
async function assign(url) {
  await mentor.goto(url); await mentor.getByRole("button", { name: T("Assign to a group") }).first().click();
  const d = mentor.locator("dialog[open]").last(), g = d.locator('select[name="group_id"]'), o = await g.locator("option").allInnerTexts();
  await g.selectOption({ index: o.findIndex((x) => /QA Writing B2/.test(x)) });
  await d.getByRole("button", { name: Exactly("Assign") }).click();
  const id = url.split("/").pop();
  for (let i = 0; i < 20; i++) { const h = sql(`select id from homework where assignment_id = '${id}'`); if (h) return h; await mentor.waitForTimeout(500); }
  throw new Error("no homework row");
}
/** Takes the test; returns what was on the screen as each question, and how many recordings of the examiner were played. */
async function take(hw) {
  const heard = [], played = [];
  student.on("response", (r) => { if (/examiner-voice/.test(r.url())) played.push(r.status()); });
  await student.goto(`${BASE}/exam/homework/${hw}`);
  await student.getByRole("button", { name: T("Check my microphone") }).click();
  await student.getByRole("button", { name: T("Start the test") }).click();
  for (let n = 0; n < 5; n++) {
    const finish = student.getByRole("button", { name: T("Finish answer") }), ready = student.getByRole("button", { name: T("I am ready") });
    await finish.or(ready).first().waitFor({ timeout: 40000 });
    if (await ready.count()) { await student.screenshot({ path: `${OUT}/card.png` }); await ready.click(); await finish.waitFor(); }
    const show = student.getByRole("button", { name: T("Show the question") }); if (await show.count()) await show.click();
    heard.push((await student.locator('[aria-live="polite"]').innerText()).split("\n")[0]);
    await student.waitForTimeout(2500); await finish.click(); await finish.waitFor({ state: "detached", timeout: 20000 });
  }
  for (let i = 0; i < 40 && sql(`select status from submissions where homework_id = '${hw}'`) !== "submitted"; i++) await student.waitForTimeout(500);
  same(sql(`select status from submissions where homework_id = '${hw}'`), "submitted", "status");
  return { heard, played: played.length };
}

let first, hw1, hw2;
await step(mentor, "mentor: a speaking test with follow-ups, by hand; approved", async () => {
  first = await make("Places one");
  same(JSON.parse(sql(`select content->'questions' from assignments where id = '${first.split("/").pop()}'`)).map((q) => [q.prompt.split("\n")[0], !!q.followup]), OWN.map((q, i) => [q, i === 2 || i === 4]), "questions");
});
await step(mentor, "mentor: records the examiner once; nothing is left to record", async () => {
  const b = await fake(), lines = 5, missing = Number(sql(`select count(*) from examiner_clips where center_id = '${CENTER}'`)) ? 1 : lines;
  await see(mentor, "{made} of {of} questions are recorded. For the others the student's device reads the text aloud, or shows it.");
  await mentor.getByRole("button", { name: T("Record the examiner's voice") }).click(); await see(mentor, "Every question is recorded. All students hear the same voice.", 30000);
  same((await fake()).voices - b.voices, missing, "voice requests"); same(await mentor.getByRole("button", { name: T("Record the examiner's voice") }).count(), 0, "button");
  same(sql(`select count(*) || ':' || bool_and(ok) from ai_requests where center_id = '${CENTER}' and kind = 'audio' and created_at > to_timestamp(${RUN} / 1000.0)`), "1:true", "one paid request");
});
await step(student, "student: hears the recordings; the author's follow-ups are asked; no AI", async () => {
  hw1 = await assign(first); const b = await fake(), r = await take(hw1);
  same(r.heard, OWN, "questions"); if (r.played < 5) throw new Error(`only ${r.played} recordings were fetched`); same((await fake()).calls, b.calls, "AI calls");
  return `${r.played} recordings played`;
});
await step(student, "student: is told that it is with the teacher", async () => { await student.goto(`${BASE}/student/homework/${hw1}`); await see(student, "Places one"); if (await student.getByText(/band 6/i).count()) throw new Error("a band is shown"); });
await step(mentor, "mentor: no AI marks; a band for each criterion gives the band and the score", async () => {
  same(sql(`select count(*) from assessment_jobs j join submissions s on s.id = j.submission_id where s.homework_id = '${hw1}'`), "0", "marking jobs");
  await mentor.goto(`${BASE}/homework/${hw1}`); await mentor.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click();
  const d = mentor.locator("dialog[open]").last();
  await d.getByText(T("Speaking is marked by the teacher for now. Listen to each recording; the student sees your mark, band and feedback.")).waitFor();
  same(await d.locator("audio").count(), 5, "recordings"); same(await d.getByRole("button", { name: T("Mark with AI") }).count(), 0, "AI button");
  const use = d.getByRole("button", { name: T("Use these marks") }); if (await use.isEnabled()) throw new Error("usable before every criterion is there");
  const selects = d.locator("details select"); same(await selects.count(), 4, "criteria");
  for (const [i, v] of ["6.5", "6", "6.5", "7"].entries()) await selects.nth(i).selectOption(v);
  await use.click(); same(await d.locator('input[name="band"]').inputValue(), "6.5", "band"); same(await d.locator('input[name="score"]').inputValue(), "72.22", "score");
  await mentor.screenshot({ path: `${OUT}/criteria.png`, fullPage: true });
  const f = d.locator('textarea[name="feedback"]'); if (!/6\.5.*6\.0.*6\.5.*7\.0/s.test(await f.inputValue())) throw new Error("no criteria in the feedback");
  await f.fill(`${await f.inputValue()}\nSpeak a little more slowly.`); await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached", timeout: 15000 });
  return sql(`select status || ' ' || score from submissions where homework_id = '${hw1}'`);
});
await step(student, "student: sees the teacher's band and feedback", async () => { await student.goto(`${BASE}/student/homework/${hw1}`); await see(student, /Speak a little more slowly/); await see(student, /6[.,]5/); });
const NO_AI = !!process.env.QA_NO_AI;   // the app runs as it launches: AI_STUDENT_PRIVACY is not confirmed
if (NO_AI) {
  let hw;
  await step(student, "launch settings: a writing test is written and handed in", async () => {
    const b = await fake();
    await mentor.goto(`${BASE}/homework/new/exam?kind=writing`);
    const label = (en) => mentor.getByLabel(Exactly(en)).first();
    await label("Title").fill("Launch writing"); await label("Task 1").fill("The table shows visitors to two cities. Write at least 150 words."); await label("Task 2").fill("Is tourism good for a city? Write at least 250 words.");
    await mentor.getByRole("button", { name: T("Save test") }).click(); await mentor.waitForURL(/\/homework\/assignments\/[0-9a-f-]{36}/); const url = mentor.url();
    await am.goto(url); await am.getByRole("button", { name: Exactly("Approve") }).click(); await am.getByText(Exactly("Approved")).first().waitFor();
    hw = await assign(url);
    await student.goto(`${BASE}/exam/homework/${hw}`); await student.getByRole("button", { name: T("Start the test") }).click();
    for (const n of [0, 1]) { await student.getByRole("tab").nth(n).click(); await student.locator("textarea").first().fill(`Tourism brings money and work to a city. Task ${n + 1}. `.repeat(30)); await student.waitForTimeout(300); }
    await student.getByRole("button", { name: Exactly("Hand in") }).click(); await student.getByRole("button", { name: Exactly("Hand in") }).last().click();
    for (let k = 0; k < 40 && sql(`select status from submissions where homework_id = '${hw}'`) !== "submitted"; k++) await student.waitForTimeout(500);
    same(sql(`select status from submissions where homework_id = '${hw}'`), "submitted", "status"); same((await fake()).calls, b.calls, "AI calls");
  });
  await step(mentor, "launch settings: the mentor marks both tasks by the criteria", async () => {
    await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click();
    const d = mentor.locator("dialog[open]").last(), selects = d.locator("details select"); await selects.first().waitFor(); same(await selects.count(), 8, "criteria");
    for (let k = 0; k < 8; k++) await selects.nth(k).selectOption(k < 4 ? "5" : "6.5");
    await d.getByRole("button", { name: T("Use these marks") }).click(); same(await d.locator('input[name="band"]').inputValue(), "6", "band: Task 2 counts twice");
    const f = d.locator('textarea[name="feedback"]'); await f.fill(`${await f.inputValue()}\nPlan before you write.`); await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached" });
    return sql(`select status || ' ' || score from submissions where homework_id = '${hw}'`);
  });
  await step(student, "launch settings: the student sees the teacher's band and feedback", async () => { await student.goto(`${BASE}/student/homework/${hw}`); await see(student, /Plan before you write/); await see(student, /6[.,]0/); });
} else {
await step(jamy, "Jamy admin: both switches are off, and need a reason", async () => {
  await jamy.goto(`${BASE}/platform/ai`); await see(jamy, "AI does not mark speaking: teachers do"); await see(jamy, "AI asks no follow-up questions: the author's own are asked");
  const row = jamy.locator("div").filter({ has: jamy.getByText(T("AI asks no follow-up questions: the author's own are asked")) }).last();
  await row.getByRole("button", { name: Exactly("Switch on") }).click(); const d = jamy.locator("dialog[open]").last();
  await d.locator('textarea[name="reason"]').fill("A local test of the follow-up questions"); await d.locator('button[type="submit"]').last().click();
  await see(jamy, "AI may ask follow-up questions in a speaking test"); same(sql("select speaking_on || ':' || followups_on from app.ai_total"), "false:true", "switches");
});
await step(student, "student: the AI asks about the answer, in the author's place, without the author's recording", async () => {
  const second = await make("Places two"); await see(mentor, "Every question is recorded. All students hear the same voice.");   // the same words: nothing to pay
  hw2 = await assign(second); const b = await fake(), r = await take(hw2);
  same(r.heard.slice(0, 4), [OWN[0], OWN[1], AI, OWN[3]], "questions"); const a = await fake(); same(a.followups - b.followups, 2, "AI questions");
  same(r.heard[4], OWN[4], "the same question twice is not asked: the spare is");
  same(sql(`select string_agg(question_id || ':' || coalesce(prompt, 'spare'), ',' order by question_id) from submission_followups f join submissions s on s.id = f.submission_id where s.homework_id = '${hw2}'`), `q3:${AI},q5:spare`, "stored");
});
await step(mentor, "mentor: sees the question that was really asked", async () => {
  await mentor.goto(`${BASE}/homework/${hw2}`); await mentor.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click();
  const d = mentor.locator("dialog[open]").last(); await d.getByText(new RegExp(esc(AI))).first().waitFor(); await d.getByText(T("follow-up, asked by the AI")).first().waitFor();
  same(await d.getByText(new RegExp(esc(OWN[2]))).count(), 0, "the author's question");
});
}
sql("update app.ai_total set speaking_on = false, followups_on = false");
await browser.close();
console.log(bad ? `${bad} FAILED` : `ALL PASSED; screenshots in ${OUT}`); process.exit(bad ? 1 : 0);
