// A day is the centre's day, on the pages (docs/CENTRE-DATES.md). LOCAL stack only (tests/e2e/homework/lib.mjs).
// Homework set in the night on the day a student joined: the same list and the same numbers for the mentor, the
// student and the parent. Then the two first-day defects through the real forms: a new student and a lead.
//   node --no-warnings tests/e2e/centre-dates-qa.mjs     (at any hour; from 00:00 to 05:00 on the 1st it is also the live case)
import { signIn, step, write, approve, assign, ok, sql, done, BASE, T } from "./homework/lib.mjs";
import { add, at, centreDay, monthOf } from "./dates.mjs";
const [am, owner, mentor, st, parent] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.owner@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test", true), signIn("qa.parent@linguabc.test", true)]);
const RUN = String(Date.now()).slice(-5), title = (s) => `Day ${s} ${RUN}`, TODAY = centreDay(), DAY = add(TODAY, -3);
const ALI = sql("select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test' limit 1");
const group = JSON.parse(sql(`select row_to_json(g) from (select g.id, g.name from groups g join enrollments e on e.group_id=g.id where e.student_id='${ALI}' and e.status='active' order by g.created_at limit 1) g`));
const started = sql(`select start_date from enrollments where student_id='${ALI}' and group_id='${group.id}' and status='active'`);
const BEFORE = sql(`select coalesce(string_agg(quote_literal(id), ','), 'null') from enrollments where group_id='${group.id}'`);
const CASES = [["evening before", add(DAY, -1), "23:59", false], ["midnight", DAY, "00:00", true], ["half past two", DAY, "02:30", true], ["just before five", DAY, "04:59", true], ["noon", DAY, "12:00", true]];

await step(mentor, "five homeworks: the evening before the student joined, and 00:00, 02:30, 04:59 and 12:00 of the day itself", async () => {
  sql(`update enrollments set start_date='${DAY}' where student_id='${ALI}' and group_id='${group.id}' and status='active'`);
  for (const [name, day, time] of CASES) {
    const id = await write(mentor, { title: title(name), skill: "grammar", level: "A2", qs: [{ type: "mc", prompt: "Choose the right word.", options: ["go", "goes", "going"], answer: 1 }] });
    await approve(am, id); const hw = await assign(mentor, id, group.name);
    sql(`update homework set assigned_at='${at(day, time)}', due_at='${at(add(DAY, 1), "18:00")}' where id='${hw}'`);
  }
});
/** What one person sees on their progress page: which of the five, and the "Homework done" number. */
async function seen(page, path) {
  await page.goto(`${BASE}${path}`); const tile = page.getByText(T("Homework done")).first(); await tile.waitFor();
  const text = await page.locator("main").innerText();
  return { list: CASES.map(([n]) => n).filter((n) => text.includes(title(n))), done: /(\d+\/\d+)/.exec(await tile.locator("xpath=..").innerText())?.[1] };
}
await step(null, "mentor, student, parent and owner see the same homework and the same numbers", async () => {
  const views = { mentor: await seen(mentor, `/students/${ALI}?tab=progress`), student: await seen(st, "/student/progress"), parent: await seen(parent, "/parent/progress"), owner: await seen(owner, `/students/${ALI}?tab=progress`) };
  const want = CASES.filter((c) => c[3]).map((c) => c[0]).join();
  for (const [who, v] of Object.entries(views)) { ok(v.list.join() === want, `${who} sees ${v.list.join() || "none"}`); ok(v.done && v.done === views.mentor.done, `${who}: ${v.done}, mentor: ${views.mentor.done}`); }
  return views.mentor.done;
});
sql(`update enrollments set start_date='${started}' where student_id='${ALI}' and group_id='${group.id}' and status='active'`);

const firstDay = (name) => sql(`select e.start_date || '|' || s.joined_on || '|' || (select string_agg(i.period::text, ' ' order by i.period) from invoices i where i.enrollment_id=e.id) from students s join enrollments e on e.student_id=s.id where s.full_name='${name}'`);
const want = `${TODAY}|${TODAY}|${monthOf(TODAY)}`;
await step(owner, "a new student added now owes this month only and joined today", async () => {
  const name = `Dora Day${RUN}`; await owner.goto(`${BASE}/students`); await owner.getByRole("button", { name: T("Add student") }).first().click();
  const d = owner.locator("dialog[open]").last(); await d.locator('input:visible').first().fill(name);
  for (let i = 0; i < 6 && !firstDayDone(name); i++) {
    const g = d.locator("select").filter({ has: owner.locator(`option[value="${group.id}"]`) }); if (await g.count()) await g.first().selectOption(group.id);
    const next = d.locator('button[type="submit"], button').filter({ hasText: /continue|next|davom|keyingi|далее|продолж|add student|qo.sh|добав|create|enrol/i }).last(); await next.click(); await owner.waitForTimeout(700);
  }
  ok(firstDay(name) === want, `${firstDay(name) || "not saved"}, not ${want}`);
});
function firstDayDone(name) { return sql(`select count(*) from students where full_name='${name}'`) !== "0"; }
await step(null, "the owner's own calls: a lead and an existing student without a date, then the daily job twice", async () => {
  const uid = sql("select id from auth.users where email='qa.owner@linguabc.test'"), as = `begin; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
  const center = sql(`select center_id from students where id='${ALI}'`), n1 = `Lead Day${RUN}`, n2 = `Old Day${RUN}`;
  sql(`insert into leads (center_id, branch_id, full_name, phone, source, stage) select '${center}', branch_id, '${n1}', '+99890${RUN}77', 'other', 'new' from groups where id='${group.id}'; insert into students (center_id, full_name) values ('${center}', '${n2}')`);
  sql(`${as} select convert_lead((select id from leads where full_name='${n1}'), '${group.id}'); select enroll_student((select id from students where full_name='${n2}'), '${group.id}'); commit`);
  sql(`select app.auto_bill_center('${center}'), app.auto_bill_center('${center}')`);
  for (const n of [n1, n2]) ok(firstDay(n) === want, `${n}: ${firstDay(n)}, not ${want}`);
});
// the group goes back to who was in it: later suites set homework for it and read one answer
sql(`update enrollments set status='dropped', end_date=start_date where group_id='${group.id}' and id not in (${BEFORE})`);
await done();
