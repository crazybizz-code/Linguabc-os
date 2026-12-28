// Batch 2: chosen students, deadlines, withdrawing, correction, drafts, editing and copies.
import { signIn, step, write, assign, answer, approve, sub, ok, sql, done, BASE, T, X, field, log } from "./lib.mjs";
const [am, mentor, st] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test", true)]);
const group = sql("select g.id from groups g join memberships m on m.id=g.mentor_id where m.full_name is not null and m.role='mentor' order by g.created_at limit 1"), center = sql(`select center_id from groups where id='${group}'`);
const me = sql(`select s.id||'|'||s.full_name from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test'`).split("|");
if (sql(`select count(*) from students where center_id='${center}' and full_name='Qa Second'`) === "0")
  sql(`with s as (insert into students (center_id, full_name, status) values ('${center}','Qa Second','active') returning id) insert into enrollments (center_id, student_id, group_id, monthly_fee, status) select '${center}', id, '${group}', 100000, 'active' from s`);
sql(`update enrollments set status='active' where student_id=(select id from students where full_name='Qa Second' and center_id='${center}')`);
const mc = (prompt, options, a) => ({ type: "mc", prompt, options, answer: a });
const open = { type: "open", prompt: "Write about your town (30 words)." };
const main = async (p) => { const m = p.locator("main"); for (let i = 0; i < 40 && !(await m.innerText().catch(() => "")).trim(); i++) await p.waitForTimeout(250); await p.waitForLoadState("networkidle").catch(() => {}); return (await m.innerText()).replace(/\s+/g, " "); };
const dialog = (p) => p.locator("dialog[open]").last();
const until = async (q, want) => { for (let i = 0; i < 40; i++) { if (sql(q) === want) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`${q}: ${sql(q)}, not ${want}`); };
const title = (s) => `B2 ${s} ${Date.now() % 100000}`;

let mine;
await step(mentor, "a draft is kept, opened again, finished, and is then an assignment", async () => {
  const name = title("draft");
  await mentor.goto(`${BASE}/homework/new/write`); await mentor.locator('input[maxlength="200"]').first().fill(name);
  await mentor.getByRole("button", { name: X("Save draft") }).click(); await mentor.locator('.sticky [role="status"]').waitFor();
  await am.goto(`${BASE}/homework?tab=assignments`); ok(!(await main(am)).includes(name), "another person sees the draft");
  await mentor.goto(`${BASE}/homework?tab=assignments`); await mentor.getByRole("link", { name: new RegExp(name) }).click(); await mentor.waitForURL(/draft=/);
  ok(await mentor.locator('input[maxlength="200"]').first().inputValue() === name, "the title is gone");
  const card = mentor.locator("div.rounded-\\[18px\\].p-5").filter({ has: mentor.locator('option[value="tfng"]') }).first();
  await card.locator("textarea").first().fill("The capital is"); const o = card.locator('input[maxlength="500"]:not([placeholder])'); for (const [k, v] of ["Samarkand", "Tashkent", "Khiva", "Nukus"].entries()) await o.nth(k).fill(v);
  await card.locator('input[name="correct-q1"]').nth(1).check(); await mentor.getByRole("button", { name: X("Save assignment") }).click(); await mentor.waitForURL(/assignments\/[0-9a-f-]{36}/);
  mine = mentor.url().match(/[0-9a-f-]{36}/)[0]; ok(sql(`select count(*) from assignment_drafts where title='${name}'`) === "0", "the draft is still there");
});
await step(mentor, "the mentor changes the assignment and duplicates it", async () => {
  await mentor.goto(`${BASE}/homework/assignments/${mine}`); await mentor.getByRole("link", { name: X("Edit") }).click(); await mentor.waitForURL(/edit=/);
  const card = mentor.locator("div.rounded-\\[18px\\].p-5").filter({ has: mentor.locator('option[value="tfng"]') }).first();
  ok(await card.locator('input[name="correct-q1"]').nth(1).isChecked(), "the right answer did not come back");
  await card.locator("textarea").first().fill("The capital of Uzbekistan is"); await mentor.getByRole("button", { name: X("Save changes") }).click(); await mentor.waitForURL(new RegExp(`assignments/${mine}`));
  ok(sql(`select revision||(content->'questions'->0->>'prompt') from assignments where id='${mine}'`) === "2The capital of Uzbekistan is", "not changed in place");
  await mentor.getByRole("link", { name: X("Duplicate") }).click(); await mentor.waitForURL(/copy=/); await mentor.getByRole("button", { name: X("Save assignment") }).click(); await mentor.waitForURL(/assignments\/[0-9a-f-]{36}/);
  const copy = mentor.url().match(/[0-9a-f-]{36}/)[0]; ok(copy !== mine && sql(`select count(distinct answers) from assignment_keys where assignment_id in ('${mine}','${copy}')`) === "1", "the copy has another key");
});
let one;
await step(mentor, "homework for one student: nobody else has it", async () => {
  await approve(am, mine); await mentor.goto(`${BASE}/homework/assignments/${mine}`); await mentor.getByRole("button", { name: T("Set as homework") }).first().click(); const d = dialog(mentor);
  await d.locator('[name="for"][value="students"]').check(); await d.getByRole("button", { name: X("Assign") }).click(); await d.getByRole("alert").waitFor();   // nobody chosen
  await d.locator('[name="for"][value="students"]').check(); await d.getByLabel(me[1], { exact: false }).check(); await d.getByRole("button", { name: X("Assign") }).click();
  const a = d.locator('a[href^="/homework/"]').first(); await a.waitFor(); one = (await a.getAttribute("href")).split("/").pop();
  ok(sql(`select string_agg(student_id::text, ',') from submissions where homework_id='${one}'`) === me[0], "someone else has it");
  await mentor.goto(`${BASE}/homework/${one}`); const t = await main(mentor); ok(t.includes(me[1]) && !t.includes("Qa Second"), t.slice(0, 200));
  await st.goto(`${BASE}/student/homework`); ok((await st.locator(`a[href="/student/homework/${one}"]`).count()) === 1, "the student does not see it");
});
await step(mentor, "a new deadline and note reach the student", async () => {
  await mentor.goto(`${BASE}/homework/${one}`); await mentor.getByRole("button", { name: T("Change deadline or note") }).click(); const d = dialog(mentor);
  const day = new Date(Date.now() + 9 * 86400e3).toISOString().slice(0, 10); await d.locator('[name="due_date"]').fill(day); await d.locator('[name="due_time"]').fill("18:30"); await d.locator('[name="note"]').fill("Take your time"); await d.getByRole("button", { name: X("Save") }).click();
  await until(`select to_char(due_at at time zone 'Asia/Tashkent','YYYY-MM-DD HH24:MI') from homework where id='${one}'`, `${day} 18:30`);
  await st.goto(`${BASE}/student/homework/${one}`); const t = await main(st); ok(/18:30/.test(t) && /Take your time/.test(t), t.slice(0, 200));
});
await step(am, "once a student has started, the questions are safe: a change becomes a copy", async () => {
  await st.goto(`${BASE}/student/homework/${one}`); await field(st, 0).locator("label").nth(0).click(); await st.getByRole("button", { name: X("Save") }).click(); await until(`select status from submissions where homework_id='${one}'`, "in_progress");
  await am.goto(`${BASE}/homework/new/write?edit=${mine}`); await am.locator("textarea").nth(1).fill("Another question?"); await am.getByRole("button", { name: X("Save changes") }).click(); await am.locator('.sticky [role="alert"]').waitFor();
  await am.getByRole("button", { name: X("Save as a copy") }).click(); await am.waitForURL((u) => /assignments\//.test(u.pathname) && !u.pathname.includes(mine));
  ok(sql(`select revision from assignments where id='${mine}'`) === "2", "the original changed");
});
let w;
await step(st, "return, correct, hand in again: both attempts and both marks are there", async () => {
  const id = await write(am, { title: title("town"), skill: "writing", level: "A2", course: "general", qs: [mc("Choose a", ["a", "b"], 0), open] }); w = await assign(am, id);
  await answer(st, w, [0, "My town is small. I like it."]);
  const review = async (score, text) => { await mentor.goto(`${BASE}/homework/${w}`); await mentor.getByRole("button", { name: T("Review") }).last().click(); const d = dialog(mentor); await d.locator('[name="score"]').fill(String(score)); await d.locator('[name="feedback"]').fill(text); await d.getByRole("button", { name: X("Save review") }).click(); await until(`select round(score) from submissions where homework_id='${w}' and student_id='${me[0]}'`, String(score)); };
  await review(55, "Too short");
  await mentor.goto(`${BASE}/homework/${w}`); await mentor.getByRole("button", { name: X("Return") }).first().click(); const d = dialog(mentor); await d.locator('[name="note"]').fill("Write 30 words about the streets"); await d.getByRole("button", { name: X("Return") }).click();
  await until(`select status::text||attempt from submissions where homework_id='${w}' and student_id='${me[0]}'`, "in_progress2");
  await st.goto(`${BASE}/student/homework`); ok(/To correct/.test(await main(st)), "the list does not say it came back");
  await st.goto(`${BASE}/student/homework/${w}`); let t = await main(st); ok(/Write 30 words about the streets/.test(t) && /Attempt 1/.test(t) && /55%/.test(t), t.slice(0, 400));
  ok(await field(st, 1).locator("textarea").inputValue() === "My town is small. I like it.", "the old text is not there to correct");
  await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await st.getByText(/Nothing is corrected yet/).waitFor();
  await field(st, 1).locator("textarea").fill("My town is small but its streets are wide and green. There are many trees, two schools and an old market where my family buys fruit every Sunday."); await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await st.locator("fieldset").first().waitFor({ state: "detached" });
  await mentor.goto(`${BASE}/homework/${w}`); await mentor.locator("details summary").filter({ hasText: /55%/ }).first().click(); ok(/My town is small\. I like it\./.test(await main(mentor)), "the mentor does not see the first attempt");
  await review(85, "Much better"); await st.goto(`${BASE}/student/homework/${w}`); t = await main(st); ok(/85%/.test(t) && /Much better/.test(t) && /55%/.test(t), t.slice(0, 400));
});
await step(mentor, "withdrawing: the student who did it keeps it, the rest are free of it", async () => {
  await mentor.goto(`${BASE}/homework/${w}`); await mentor.getByRole("button", { name: X("Withdraw") }).click(); const d = dialog(mentor); await d.locator('[name="reason"]').fill("New topic"); await d.getByRole("button", { name: X("Withdraw") }).click(); await until(`select withdrawn_reason from homework where id='${w}'`, "New topic");
  ok(sql(`select count(*) from submissions where homework_id='${w}'`) === "1", "rows left"); await st.goto(`${BASE}/student/homework/${w}`); ok(/85%/.test(await main(st)), "the result is gone");
  await mentor.goto(`${BASE}/homework/${one}`); await mentor.getByRole("button", { name: X("Withdraw") }).click(); await dialog(mentor).getByRole("button", { name: X("Withdraw") }).click(); await until(`select withdrawn_at is not null from homework where id='${one}'`, "t");
  await st.goto(`${BASE}/student/homework`); ok(await st.locator(`a[href="/student/homework/${one}"]`).count() === 0, "still in the student's list");
});
await step(st, "a spoken answer comes back and is recorded again on a phone", async () => {
  const id = await write(am, { title: title("talk"), skill: "speaking", level: "B1", course: "general", qs: [{ type: "speak", prompt: "Talk about your family", secs: 60 }] }); const h = await assign(am, id); await answer(st, h, ["REC"]);
  const first = sub(h).answers.q1; sql(`select 1`); await mentor.goto(`${BASE}/homework/${h}`); await mentor.getByRole("button", { name: X("Return") }).first().click(); const d = dialog(mentor); await d.locator('[name="note"]').fill("Louder, please"); await d.getByRole("button", { name: X("Return") }).click(); await until(`select status::text||attempt from submissions where homework_id='${h}' and student_id='${me[0]}'`, "in_progress2");
  await st.goto(`${BASE}/student/homework/${h}`); const again = field(st, 0).getByRole("button", { name: /record/i }).first(); await again.click(); await st.waitForTimeout(2500); await field(st, 0).getByRole("button", { name: X("Stop") }).click();
  for (let i = 0; i < 60 && sub(h).answers.q1 === first; i++) await st.waitForTimeout(250);
  await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await st.locator("fieldset").first().waitFor({ state: "detached" });
  const now = sub(h); ok(now.answers.q1 !== first, "the same recording"); ok(sql(`select count(*) from storage.objects where bucket_id='speaking-answers' and name in ('${first}','${now.answers.q1}')`) === "2", "a recording is gone");
  await mentor.goto(`${BASE}/homework/${h}`); await mentor.locator("details summary").first().click(); ok(await mentor.locator("details audio").count() === 1, "the mentor cannot hear the first attempt");
});
await step(am, "a writing test: draft, save, copy with its table, archive and back", async () => {
  await am.goto(`${BASE}/homework/new/exam?kind=writing`); const name = title("test"); const inputs = am.locator('input[maxlength="200"]');
  await am.getByLabel(T("Title")).first().fill(name).catch(() => inputs.nth(1).fill(name)); await am.getByRole("button", { name: X("Save draft") }).click(); await am.locator('.sticky [role="status"]').waitFor();
  await am.goto(`${BASE}/homework?tab=assignments`); await am.getByRole("link", { name: new RegExp(name) }).click(); await am.waitForURL(/exam\?draft=/);
  const areas = am.locator("textarea"); await areas.nth(0).fill("The table shows rain."); await areas.nth(1).fill("Year | Tashkent\n2010 | 400\n2020 | 380"); await areas.nth(2).fill("Discuss both views."); await am.getByRole("button", { name: X("Save test") }).click(); await am.waitForURL(/assignments\/[0-9a-f-]{36}/); const id = am.url().match(/[0-9a-f-]{36}/)[0];
  await am.getByRole("link", { name: X("Duplicate") }).click(); await am.waitForURL(/copy=/); await am.getByRole("button", { name: X("Save test") }).click(); await am.waitForURL((u) => /assignments\//.test(u.pathname) && !u.pathname.includes(id)); const copy = am.url().match(/[0-9a-f-]{36}/)[0];
  ok(sql(`select count(distinct content) from assignments where id in ('${id}','${copy}')`) === "1", "the copy is not the same test");
  await am.getByRole("button", { name: X("Archive") }).click(); await am.getByRole("button", { name: X("Yes") }).click(); await until(`select status from assignments where id='${copy}'`, "archived"); await am.getByRole("button", { name: X("Bring back") }).click(); await until(`select status from assignments where id='${copy}'`, "approved");
});
sql(`update enrollments set status='dropped' where student_id=(select id from students where full_name='Qa Second' and center_id='${center}')`);   // the other walks expect one student in the group
await done();
