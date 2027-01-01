// The family's chat with the centre and the receipts of a student and a parent:
// reached by tapping, on seven widths, and closed to everybody else's.
// LOCAL stack only, after mobile/seed.sql. No AI.   QA_OUT=<dir> node --no-warnings tests/e2e/mobile/family.mjs
import { writeFileSync } from "node:fs";
import { signIn, step, ok, sql, done, BASE, X } from "../homework/lib.mjs";
const [pa, st, mentor] = await Promise.all([signIn("qa.parent@linguabc.test", true), signIn("qa.student@linguabc.test", true), signIn("qa.mentor@linguabc.test", true)]);
const OUT = process.env.QA_OUT ?? "/tmp/jamy-homework-qa", RUN = String(Date.now()).slice(-5);
const ME = "(select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test')";
const C = sql(`select center_id from students where id=${ME}`);
const thread = (who) => { sql(`insert into chat_threads (center_id, kind, student_id) values ('${C}','student','${who}') on conflict do nothing`); return sql(`select id from chat_threads where student_id='${who}'`); };
const me = sql(`select ${ME}`), other = sql(`select s.id from students s join payments p on p.student_id=s.id where s.center_id='${C}' and s.id<>${ME} order by s.full_name limit 1`);
ok(other, "run mobile/seed.sql first");
const mine = thread(me), theirs = thread(other);
const pay = (who) => sql(`select id from payments where student_id='${who}' order by paid_at desc limit 1`);
const look = (W) => { const out = []; if (document.documentElement.scrollWidth > W + 1) out.push(`the page is ${document.documentElement.scrollWidth} wide`);
  for (const e of document.querySelectorAll("main *")) { if (e.closest("svg") || !e.checkVisibility()) continue; const r = e.getBoundingClientRect(); if (r.width > 1 && (r.right > W + 1 || r.left < -1) && (!e.children.length || /^(INPUT|TEXTAREA|BUTTON)$/.test(e.tagName))) out.push(`past the edge: ${e.tagName} ${(e.innerText || "").slice(0, 30)}`); }
  for (const e of document.querySelectorAll("textarea,input:not([type=hidden])")) if (e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 16) out.push("a field makes an iPhone zoom"); return out; };
const widths = async (p, what) => { const bad = []; for (const w of [320, 360, 375, 390, 414, 430, 768]) { await p.setViewportSize({ width: w, height: w === 320 ? 568 : 844 }); await p.waitForTimeout(120); for (const x of await p.evaluate(look, w)) bad.push(`@${w} ${x}`); if (w === 390 || w === 320) writeFileSync(`${OUT}/${what}-${w}.png`, await p.screenshot()); } await p.setViewportSize({ width: 390, height: 844 }); ok(!bad.length, bad.slice(0, 5).join("; ")); };
const closed = async (p, path) => { await p.goto(BASE + path); await p.getByText("This page could not be found").waitFor(); ok(!(await p.locator("textarea").count()), `${path} opened`); };   // the page is streamed: the status is sent before the answer is known

await step(pa, "parent: opens the chat with the centre by tapping, writes, and the mentor reads it", async () => {
  await pa.goto(`${BASE}/parent/chat`); await pa.locator(`a[href="/parent/chat/${mine}"]`).tap(); await pa.waitForURL(/\/parent\/chat\//);
  const text = `Parent hello ${RUN}`; await pa.locator("textarea").fill(text); await pa.getByRole("button", { name: X("Send") }).tap(); await pa.getByText(text).waitFor();
  await pa.waitForFunction(() => !document.querySelector("textarea").value);   // sent: until then the words on the page are only the ones typed in
  await mentor.goto(`${BASE}/chat/${mine}`); await mentor.getByText(text).waitFor();
  await mentor.locator("textarea").fill(`Mentor answers ${RUN}`); await mentor.getByRole("button", { name: X("Send") }).tap(); await mentor.getByText(`Mentor answers ${RUN}`).waitFor();
  await pa.reload(); await pa.getByText(`Mentor answers ${RUN}`).waitFor();
});
await step(pa, "parent chat fits seven widths", () => widths(pa, "parent-chat"));
for (const [p, who] of [[st, "student"], [pa, "parent"]]) {
  await step(p, `${who}: opens a receipt from Payments by tapping; it fits seven widths`, async () => {
    await p.goto(`${BASE}/${who}/payments`); await p.locator(`a[href="/${who}/receipt/${pay(me)}"]`).first().tap(); await p.waitForURL(/\/receipt\//);
    const no = sql(`select receipt_no from payments where id='${pay(me)}'`); await p.getByText(no).first().waitFor(); await widths(p, `${who}-receipt`);
  });
  await step(p, `${who}: another student's receipt and conversation stay closed`, async () => { await closed(p, `/${who}/receipt/${pay(other)}`); await closed(p, `/${who}/chat/${theirs}`); });
}
await done();
