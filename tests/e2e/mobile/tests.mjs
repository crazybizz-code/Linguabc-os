// The four full tests set as homework (/exam/homework), on seven widths: the
// start page, the running test and "Hand in", nothing past the edge and every
// button within reach. Copies tests that batch4, batch5 and speaking-qa made.
// LOCAL stack only, no AI.   QA_OUT=<dir> node --no-warnings tests/e2e/mobile/tests.mjs
import { writeFileSync } from "node:fs";
import { signIn, step, ok, sql, done, BASE, T, X } from "../homework/lib.mjs";
const st = await signIn("qa.student@linguabc.test", true), OUT = process.env.QA_OUT ?? "/tmp/jamy-homework-qa";
await st.context().grantPermissions(["microphone"]);
const cdp = await st.context().newCDPSession(st);
const size = async (width, height) => { await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true, screenWidth: width, screenHeight: height }); await st.waitForTimeout(150); };
const ME = "(select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test')";
const look = (W) => {
  const out = new Set(); if (innerWidth !== W) out.add(`the screen is ${innerWidth}`); if (document.documentElement.scrollWidth > W + 1) out.add(`the page is ${document.documentElement.scrollWidth} wide`);
  for (const e of document.querySelectorAll("body *")) { if (e.closest("svg") || !e.checkVisibility()) continue; const r = e.getBoundingClientRect(); if (r.width > 1 && (r.right > W + 1 || r.left < -1) && (!e.children.length || /^(INPUT|SELECT|TEXTAREA|BUTTON|IMG|AUDIO)$/.test(e.tagName)) && !e.closest(".sr-only")) out.add(`past the edge: ${e.tagName} ${(e.innerText || "").slice(0, 30)}`); }
  for (const e of document.querySelectorAll("input:not([type=radio],[type=checkbox],[type=range],[type=file],[type=hidden]),textarea,select")) if (e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 16) out.add("a field makes an iPhone zoom");
  for (const e of document.querySelectorAll("button")) if (e.checkVisibility() && e.getBoundingClientRect().height < 32) out.add(`low button: ${e.innerText.slice(0, 24)}`);
  return [...out];
};
const all = async (what) => { const bad = []; for (const w of [320, 360, 375, 390, 414, 430, 768]) { await size(w, w === 320 ? 568 : w === 768 ? 1024 : 844); for (const x of await st.evaluate(look, w)) bad.push(`${what} @${w}: ${x}`); if (w === 390 || w === 320) writeFileSync(`${OUT}/${what.replace(/\W+/g, "-")}-${w}.png`, Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } await size(390, 844); return bad; };
for (const exam of ["reading", "listening", "writing", "speaking"]) await step(st, `${exam}: start, the running test and Hand in on seven widths`, async () => {
  const id = sql(`with src as (select h.* from homework h where h.exam='${exam}' and exists (select 1 from submissions s where s.homework_id=h.id and s.student_id=${ME}) order by coalesce(array_length(h.exam_parts,1),9) desc, h.assigned_at desc limit 1)
    insert into homework (center_id, assignment_id, group_id, assigned_by, due_at, exam, exam_title, exam_parts) select center_id, assignment_id, group_id, assigned_by, now()+interval '2 days', exam, exam_title, exam_parts from src returning id`);
  ok(id, "no such test: run homework/batch4.mjs and speaking-qa.mjs first");
  sql(`insert into submissions (center_id, homework_id, student_id) select center_id, id, ${ME} from homework where id='${id}' on conflict do nothing`);
  await st.goto(`${BASE}/exam/homework/${id}`); const start = st.getByRole("button", { name: T("Start the test") });
  let bad = [];
  if (exam === "speaking") { const mic = st.getByRole("button", { name: T("Check my microphone") }); await mic.waitFor(); bad = await all("speaking intro"); await mic.tap(); }
  await start.waitFor(); bad = bad.concat(await all(`${exam} start`)); await start.tap();
  if (exam === "speaking") { await st.getByText(T("The examiner is speaking…")).or(st.getByText(T("Recording: speak now"))).first().waitFor({ timeout: 25000 }); bad = bad.concat(await all("speaking asked")); }
  else {
    await st.getByRole("timer").waitFor({ timeout: 25000 }); bad = bad.concat(await all(`${exam} running`));
    if (exam === "reading") { await st.getByRole("button", { name: X("Questions") }).tap(); bad = bad.concat(await all("reading questions")); }
    await st.getByRole("button", { name: X("Hand in") }).tap(); bad = bad.concat(await all(`${exam} hand in`));
  }
  ok(!bad.length, bad.slice(0, 6).join("; "));
});
await done();
