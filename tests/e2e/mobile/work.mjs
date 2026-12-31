// The daily work, everybody on a phone (390 wide, touch): homework from the
// mentor's phone to the mark, a full-screen Reading exam on every width, a chat
// with the keyboard open, sheets, and forms that keep what was typed.
// LOCAL stack only, after assessment-qa.mjs. No AI call.
//   QA_OUT=<dir> node --no-warnings tests/e2e/mobile/work.mjs
import { writeFileSync } from "node:fs";
import { signIn, step, write, approve, assign, answer, ok, sql, done, browser, BASE, T, X } from "../homework/lib.mjs";
const [mentor, am, st] = await Promise.all(["mentor", "am", "student"].map((w) => signIn(`qa.${w}@linguabc.test`, true)));
const WIDTHS = [320, 360, 375, 390, 414, 430, 768], RUN = String(Date.now()).slice(-5);
const spent = sql("select count(*) from ai_requests");
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id join auth.users u on u.id=m.user_id where u.email='qa.mentor@linguabc.test' order by g.created_at limit 1");
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - screen.width);
/** In sight, inside the screen, and nothing lies over it. */
const reachable = (l) => l.evaluate((e) => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 && !!top && (e.contains(top) || top.contains(e)); });

let hw;
await step(mentor, "mentor writes homework on a phone; the academic manager approves it on a phone", async () => {
  const id = await write(mentor, { title: `Phone ${RUN}`, skill: "reading", level: "B1", passage: "The canal was dug in 1890. ".repeat(30), qs: [
    { type: "mc", prompt: "When was the canal dug?", options: ["1790", "1890", "1990"], answer: 1 }, { type: "open", prompt: "What do you think of the canal?" }] });
  ok(await wide(mentor) <= 1, "the page is wider than the phone");
  await approve(am, id); hw = await assign(mentor, id, group);
});
await step(st, "student answers and hands in on a phone", async () => {
  await answer(st, hw, [1, "I think it helped the farmers a lot."]);
  ok(sql(`select status from submissions where homework_id='${hw}' and submitted_at is not null limit 1`) === "submitted", "handed in");
});
await step(mentor, "mentor marks it on a phone; the student sees the mark and the words", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`);
  await mentor.getByRole("button", { name: X("Review") }).first().tap();
  const d = mentor.locator("dialog[open]").last(); await d.locator('[name="feedback"]').fill("Good. Mind the articles.");
  const score = d.locator('input[name="score"]'); if (await score.count()) await score.fill("85");
  const save = d.getByRole("button", { name: T("Save review") }); await save.scrollIntoViewIfNeeded(); ok(await reachable(save), "Save review can be tapped");
  const box = await d.boundingBox(); ok(box.x >= 0 && box.width <= 390 && box.y >= 0, `the sheet fits: ${JSON.stringify(box)}`);
  await save.tap(); await d.waitFor({ state: "hidden", timeout: 15000 });
  await st.goto(`${BASE}/student/homework/${hw}`); await st.getByText("Mind the articles").waitFor();
});

// a full-screen window can only be given another size through the emulator
const cdp = await st.context().newCDPSession(st);
const size = (width, height) => cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true, screenWidth: width, screenHeight: height });
let mock;
await step(st, "a full-screen Reading exam: Submit, the time and every question are in reach on seven widths", async () => {
  mock = crypto.randomUUID();
  const test = sql("select id from library_tests where skill='reading' and status='published' order by title='QA Reading Test' desc limit 1");
  sql(`insert into mock_sessions (id, center_id, group_id, name, scheduled_at, exam, status, reading_test_id) select '${mock}', g.center_id, g.id, 'Phone mock ${RUN}', now(), 'ielts', 'scheduled', '${test}' from groups g where g.name='${group}' limit 1;
       insert into mock_results (center_id, mock_session_id, student_id) select e.center_id, '${mock}', e.student_id from enrollments e join groups g on g.id=e.group_id where g.name='${group}' on conflict do nothing`);
  await st.goto(`${BASE}/exam/${mock}/reading`); await st.getByRole("button", { name: /start the test/ }).tap();
  const submit = st.getByRole("button", { name: "Submit", exact: true }); await submit.waitFor({ timeout: 20000 });
  for (const w of WIDTHS) {
    await size(w, w === 320 ? 568 : 844); await st.waitForTimeout(200);
    ok(await st.evaluate(() => innerWidth) === w, `the screen is ${w} wide`);
    ok(await wide(st) <= 1, `${w}: wider than the screen`); ok(await reachable(submit), `${w}: Submit is out of reach`);
    if (w < 768) {
      await st.getByRole("button", { name: "Passage", exact: true }).tap(); ok(await st.locator("article").isVisible(), `${w}: the passage`);
      ok((await st.locator("article").boundingBox()).height > (w === 320 ? 200 : 450), `${w}: the passage has room to be read`);
      await st.getByRole("button", { name: "Questions", exact: true }).tap(); ok(await st.locator("#q-1").isVisible() && !(await st.locator("article").isVisible()), `${w}: the questions`);
    }
    writeFileSync(`${process.env.QA_OUT ?? "/tmp/jamy-homework-qa"}/exam-${w}.png`, Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));   // st.screenshot() would go back to 390
  }
  await size(390, 844);
  await st.getByRole("button", { name: "Passage", exact: true }).tap(); await st.locator("footer").getByRole("button", { name: "14", exact: true }).tap();
  await st.locator("#q-14").waitFor(); await st.waitForTimeout(600); ok(await reachable(st.locator("#q-14 label").first()), "a number leads to its question");
});
await step(st, "the exam answers are saved and handed in from the phone", async () => {
  await st.locator("#q-14 label").first().tap(); await st.waitForTimeout(2500);
  await st.getByRole("button", { name: "Submit", exact: true }).tap(); await st.getByRole("button", { name: "Submit", exact: true }).last().tap();
  for (let i = 0; i < 40 && sql(`select count(*) from mock_attempts where mock_session_id='${mock}' and submitted_at is not null`) !== "1"; i++) await st.waitForTimeout(250);
  ok(sql(`select answers ? 'q14' from mock_attempts where mock_session_id='${mock}' and submitted_at is not null`) === "t", "q14 was kept");
});

const text = `Phone hello ${RUN}`;
await step(st, "chat: with the keyboard open the box and Send stay in sight, the bar steps aside; the mentor reads it", async () => {
  await st.goto(`${BASE}/student/chat`); await st.locator('main a[href*="/student/chat/"]').first().tap();
  const box = st.locator("textarea"), bar = st.locator("[data-tabbar]"), send = st.getByRole("button", { name: X("Send") });
  await box.waitFor(); ok(await bar.isVisible(), "the bar is there before typing");
  await box.tap(); await st.setViewportSize({ width: 390, height: 470 }); await st.waitForTimeout(400);   // what Android does under the keyboard
  await box.fill(text); ok(!(await bar.isVisible()), "the bar is gone while typing");
  await box.scrollIntoViewIfNeeded(); ok(await reachable(box) && await reachable(send), "the box and Send are in sight");
  ok(await box.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)) >= 16, "16px letters: no zoom");
  await send.tap(); await st.getByText(text).waitFor(); await st.setViewportSize({ width: 390, height: 844 }); await st.locator("main").tap({ position: { x: 5, y: 5 } }); await st.waitForTimeout(700); ok(await bar.isVisible(), "the bar is back");
  await mentor.goto(`${BASE}/chat`); await mentor.locator('main a[href^="/chat/"]').first().tap(); await mentor.getByText(text).first().waitFor();
});

await step(null, "register and join: a mistake empties nothing", async () => {
  const c = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }), p = await c.newPage(); p.setDefaultTimeout(12000);
  const kept = async (typed) => { for (const [n, v] of Object.entries(typed)) ok(await p.inputValue(`input[name="${n}"]`) === v, `${n} was emptied`); };
  await p.goto(`${BASE}/register`); const reg = { name: "Yodgorbek Rasulov", center: "Phone Centre", phone: "+998 90 123", email: "qa.typo@linguabc.test", password: "Qa-pass-12345", confirm: "Qa-pass-12345" };
  for (const [n, v] of Object.entries(reg)) await p.fill(`input[name="${n}"]`, v);
  ok(await wide(p) <= 1, "register is wider than the phone");
  await p.locator('button[type="submit"]').first().tap(); await p.locator('[role="alert"]').first().waitFor(); await kept(reg);
  sql(`insert into memberships (center_id, role, status, full_name, invite_code, invite_expires_at) select center_id, 'mentor', 'invited', 'Phone Mentor', 'PHONE${RUN}ABCDEF', now()+interval '1 day' from groups where name='${group}' limit 1`);
  await p.goto(`${BASE}/join?code=PHONE${RUN}ABCDEF`); const j = { full_name: "Phone Mentor", phone: "+998 90 123", email: "", password: "Qa-pass-12345", confirm: "Qa-pass-12346" };
  for (const [n, v] of Object.entries(j)) await p.fill(`input[name="${n}"]`, v);
  await p.locator('button[type="submit"]').first().tap(); await p.locator('[role="alert"]').first().waitFor(); await kept(j);
  ok(sql("select count(*) from auth.users where email='qa.typo@linguabc.test'") === "0", "nobody was signed up by a refused form"); await c.close();
});
await step(mentor, "nothing of this asked the AI", async () => ok(sql("select count(*) from ai_requests") === spent, "an AI request"));
await done();
