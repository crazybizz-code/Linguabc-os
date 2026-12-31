// Batch 1: right marking, bands only for IELTS, the guarded answer bank.
import { signIn, step, write, assign, answer, sub, marks, ok, sql, done, BASE, T, X, field } from "./lib.mjs";
const [am, st] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.student@linguabc.test", true)]);
const go = async (d) => { const id = await write(am, d); return { id, hw: await assign(am, id) }; };
const mc = (options, answerAt, prompt = "Choose") => ({ type: "mc", prompt, options, answer: answerAt });
const bandAt = (hw) => sql(`select count(*) from submission_assessments a join submissions s on s.id=a.submission_id where s.homework_id='${hw}' and a.band is not null`);

await step(st, "options are shown whole", async () => {
  const h = await go({ title: "B1 options", skill: "vocabulary", level: "A1", qs: [mc(["I am a student", "A am a student", "10 am a student"], 0), mc(["15 minutes", "20 minutes", "30 minutes"], 1)] });
  await st.goto(`${BASE}/student/homework/${h.hw}`);
  const shown = (await field(st, 0).innerText() + await field(st, 1).innerText()).replace(/\s+/g, " ");
  ok(/I am a student.*10 am a student.*15 minutes.*30 minutes/.test(shown), shown);
});
await step(am, "a blank option in the middle keeps the right answer", async () => {
  const h = await go({ title: "B1 blank", skill: "grammar", level: "A2", qs: [mc(["Samarkand", "", "Tashkent", "Bukhara"], 2)] });
  ok(sql(`select a.content->'questions'->0->'options'->>((k.answers->'q1'->>'answer')::int) from assignments a join assignment_keys k on k.assignment_id=a.id where a.id='${h.id}'`) === "Tashkent", "another option is stored");
  await answer(st, h.hw, [1]); ok(sub(h.hw).score === 100, "the right answer is not marked right");
});
await step(am, "taking an entry out of a shared list keeps the other questions' answers", async () => {
  const mark = [{ type: "mc", prompt: "x", options: ["a", "b"], answer: 0 }, { type: "matching", prompt: "big", pool: ["cold", "wrong", "small"], answer: 2 }, { type: "matching", prompt: "hot", answer: 0 }];
  const id = await write(am, { title: "B1 list", skill: "vocabulary", level: "A1", qs: mark, before: async (p) => { await p.getByLabel(T("Remove option")).nth(3).click(); } });
  const r = sql(`select string_agg(a.content->'groups'->0->'options'->>((k.answers->q->>'answer')::int), ',' order by q) from assignments a join assignment_keys k on k.assignment_id=a.id, unnest(array['q2','q3']) q where a.id='${id}'`);
  ok(r === "small,cold", r);
});
await step(st, "Russian, Uzbek and a phone's apostrophes are marked right", async () => {
  const gap = (prompt, accepted) => ({ type: "gap", prompt, words: 1, accepted: [accepted] });
  const h = await go({ title: "B1 languages", skill: "vocabulary", level: "A2", qs: [gap("book (RU)", "книга"), gap("boy (UZ)", "o‘g‘il"), gap("He ____ like tea.", "doesn't"), gap("fir tree (RU)", "ёлка")] });
  await answer(st, h.hw, ["Книга", "o'g'il", "doesn’t", "елка"]); ok(sub(h.hw).score === 100, JSON.stringify(marks(h.hw)));
});
let ge;
await step(am, "General English writing: no IELTS task offered, no band field, no band for the student", async () => {
  await am.goto(`${BASE}/homework/new/write`); await am.locator('select:has(option[value="gap"])').selectOption("open");
  ok(await am.locator("#task-q1").count() === 0, "an IELTS task type is offered");
  ge = await go({ title: "B1 email", skill: "writing", level: "A2", course: "general", qs: [{ type: "open", prompt: "Write an email to a friend (40 words)." }] });
  await answer(st, ge.hw, ["Dear Ali, how are you? I am fine. We go to the park every day and play football. See you soon."]);
  await am.goto(`${BASE}/homework/${ge.hw}`); await am.getByRole("button", { name: T("Review") }).last().click();
  const d = am.locator("dialog[open]").last(); await d.waitFor(); ok(await d.locator('[name="band"]').count() === 0, "the mentor is offered a band");
  await d.locator('[name="score"]').fill("70"); await d.getByRole("button", { name: X("Save review") }).click(); await d.waitFor({ state: "hidden" }).catch(() => {});
  await st.goto(`${BASE}/student/homework/${ge.hw}`); await st.getByText("70%").first().waitFor(); const t = await st.locator("main").innerText(); ok(/70%/.test(t) && !/IELTS|\bband\b/i.test(t), t.slice(0, 300));
});
await step(am, "IELTS Task 2: the mentor can give a band and the student sees it", async () => {
  const h = await go({ title: "B1 essay", skill: "writing", level: "B2", course: "ielts_academic", qs: [{ type: "open", prompt: "To what extent do you agree?", task: "writing_t2" }] });
  await answer(st, h.hw, ["Homework helps people. ".repeat(60)]);
  await am.goto(`${BASE}/homework/${h.hw}`); await am.getByRole("button", { name: T("Review") }).last().click();
  const d = am.locator("dialog[open]").last(); await d.locator('[name="band"]').fill("6.5"); await d.locator('[name="score"]').fill("72"); await d.getByRole("button", { name: X("Save review") }).click(); await am.waitForTimeout(1500);
  ok(bandAt(h.hw) === "1", "no band stored"); await st.goto(`${BASE}/student/homework/${h.hw}`); ok(/6\.5/.test(await st.locator("main").innerText()), "the student does not see the band");
});
await step(null, "Library: a new centre sees no answers until it sets the item; Jamy opens it for the centre", async () => {
  sql(`insert into library_items (id,kind,title,skill,level_min,level_max,body_html,questions) values ('qa-bank','article','QA bank item','reading','B1','B2','Text','[{"id":"q1","type":"gap","prompt":"Say ____","max_words":1}]') on conflict do nothing; insert into library_answer_keys values ('qa-bank','{"q1":{"accepted":["topsecret"]}}') on conflict do nothing; delete from center_library_access`);
  const page = async () => { await am.goto(`${BASE}/homework/library/qa-bank`); return (await am.content()).includes("topsecret"); };
  ok(!(await page()), "answers shown to a centre that is not opened");
  await am.getByRole("button", { name: T("Set as homework") }).first().click(); const d = am.locator("dialog[open]").last(); await d.getByRole("button", { name: X("Assign") }).click(); const a = d.locator('a[href^="/homework/"]').first(); await a.waitFor(); const hw = (await a.getAttribute("href")).split("/").pop();
  ok(await page(), "the centre's own homework shows its answers"); await st.goto(`${BASE}/student/homework/${hw}`); ok(!(await st.content()).includes("topsecret"), "the student's page holds the answer");
  sql(`delete from homework where id='${hw}'; delete from assignments where library_item_id='qa-bank'`); ok(!(await page()), "still shown");
  sql(`insert into center_library_access (center_id) select center_id from memberships where role='academic_manager' and full_name is not null on conflict do nothing`); ok(await page(), "not shown to an opened centre"); sql("delete from center_library_access");
});
await done();
