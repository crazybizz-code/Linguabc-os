// The supervised AI beta on the real pages, with the stand-in AI: a check that
// did not pass opens nothing; a chart is read before a Task 1 is marked; one
// that cannot be read goes to the mentor without a mark; the mentor's marks by
// criterion stand beside the AI's; nothing reaches the student before the
// mentor. Then unused uploads: listed, and deleted only when Jamy says so.
// LOCAL stack only, no paid call.   QA_OUT=<dir> node tests/e2e/beta-qa.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { signIn, step, write, approve, assign, answer, ok, sql, sub, done, BASE, T, X } from "./homework/lib.mjs";
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error("local stack only");
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const [am, mentor, st, jamy] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test", true), signIn("qa.owner@linguabc.test")]);
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1"), [center, CENTRE] = sql("select c.id||'|'||c.name from centers c join groups g on g.center_id=c.id join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1").split("|");
const RUN = String(Date.now()).slice(-5), V = "assess-2027-01.1", until = async (what, fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 400)); } throw new Error(`waited for ${what}`); };
const picture = readFileSync(new URL("../../scripts/prelaunch/bars.png", import.meta.url));
const REPORT = "The chart compares how people travelled to work in 2005 and 2025. Overall, the bus became much less popular while cycling grew the most. In 2005 almost half of the people went by bus, and by 2025 this had fallen sharply. Cycling rose to about a third, and the share of cars stayed low in both years, which suggests that the new cycle lanes were used well by the people of the city.";
const dialog = (p) => p.locator("dialog[open]").last();
const before = sql(`select coalesce((select to_jsonb(l) from center_ai_limits l where center_id='${center}')::text, '')`), current = sql("select version||'|'||scale from assessment_engines where is_current order by 1"), enabled = sql(`select assessment_enabled from centers where id='${center}'`);
sql(`insert into center_ai_limits (center_id, monthly_budget_usd, assessments_per_day, assessments_per_month, features) values ('${center}', 5, 100, 1000, '{assessment,generate,extract,audio}') on conflict (center_id) do update set monthly_budget_usd=5, assessments_per_day=100, assessments_per_month=1000, features=excluded.features, valid_until=null; update centers set assessment_enabled=true where id='${center}'`);

const check = async (over) => { const { data, error } = await service.rpc("record_ai_quality_check", { p: { version: V, scope: "ielts_writing", samples: 10, within: 8, worst: 1, visuals: 5, visuals_read: 5, probes: 7, probes_passed: 7, models: ["fake/assessor"], cost_usd: 0, stand_in: false, sample_set: `QA ${RUN}`, ...over } }); if (error) throw new Error(error.message); return data; };
const row = () => jamy.locator("li").filter({ hasText: V });
await step(jamy, "Jamy: without a passed and accepted quality check the beta can't be switched on", async () => {
  sql(`delete from ai_quality_checks where version='${V}'; update assessment_engines set is_current=false where version='${V}'`);
  ok((await check({ stand_in: true })).passed === false && (await check({ visuals_read: 4 })).passed === false, "a stand-in or unread picture passes"); await jamy.goto(`${BASE}/platform/ai`);
  await row().getByRole("button", { name: X("Switch on") }).click(); await dialog(jamy).locator('[name="reason"]').fill("The pilot begins on 4 January"); await dialog(jamy).getByRole("button", { name: X("Save") }).click();
  await dialog(jamy).getByText(T("First run the quality check of this release and accept its result.")).waitFor(); ok(sql(`select is_current from assessment_engines where version='${V}'`) === "f", "on without a check"); await jamy.reload();
});
await step(jamy, "Jamy: accepts the check, writes down the privacy agreement, switches the beta on", async () => {
  ok((await check({})).passed === true, "a good check does not pass"); await jamy.reload(); await jamy.getByRole("button", { name: X("Accept") }).click(); await dialog(jamy).locator('[name="note"]').fill("QA: two teachers read all ten results."); await dialog(jamy).getByRole("button", { name: X("Accept") }).click(); await until("accepting", () => sql(`select count(*) from ai_quality_checks where version='${V}' and accepted_at is not null`) === "1");
  await jamy.reload(); await jamy.locator("li").filter({ hasText: CENTRE }).getByRole("button", { name: X("Edit") }).last().click(); const d = dialog(jamy); await d.locator('input[name="ielts_writing"]').check(); await d.locator('[name="privacy_on"]').fill(sql("select ((now() at time zone 'Asia/Tashkent')::date)::text")); await d.locator('[name="privacy_note"]').fill("QA: signed forms of students and parents, kept by the owner."); await d.getByRole("button", { name: X("Save") }).click(); await until("the centre", () => sql(`select scopes from ai_beta_centers where center_id='${center}'`) === "{ielts_writing}");
  await jamy.reload(); await row().getByRole("button", { name: X("Switch on") }).click(); await dialog(jamy).locator('[name="reason"]').fill("The pilot begins on 4 January"); await dialog(jamy).getByRole("button", { name: X("Save") }).click(); await until("switching on", () => sql(`select is_current from assessment_engines where version='${V}'`) === "t");
});
const task = async (name, prompt) => { const id = await write(mentor, { title: `BQ ${name} ${RUN}`, skill: "writing", level: "B2", course: "ielts_academic", qs: [{ type: "open", prompt, task: "writing_academic_t1" }], before: async (p) => { const l = p.locator("label").filter({ hasText: T("Add a picture") }).first(); await p.locator(`[id="${await l.getAttribute("for")}"]`).setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: picture }); await p.locator("figure img, img[src*='homework-files']").first().waitFor(); } }); await approve(am, id); return assign(mentor, id, group); };
const ai = (hw) => JSON.parse(sql(`select row_to_json(a) from submission_assessments a where submission_id='${sub(hw).id}' and source='ai' order by version desc limit 1`) || "null");
const open = async (hw) => { await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: T("Review") }).first().click(); };
let good, bad;
await step(mentor, "Task 1 with a chart: the AI gets the picture; the mentor sees what it read, marked as beta", async () => {
  good = await task("chart", "The chart shows how people travelled to work in 2005 and 2025. Write a report of at least 150 words."); await answer(st, good, [REPORT]);
  const a = await until("the AI's result", () => ai(good), 100000); ok(a.items.q1.visual?.readable && a.items.q1.criteria.length === 4 && a.band != null, JSON.stringify(a).slice(0, 300));
  const last = await (await fetch("http://localhost:54399/last")).json(); ok(last.pictures === 1, "no picture was sent");
  await open(good); await mentor.getByText(T("What the AI read in the picture:")).waitFor(); await mentor.getByText("Bus: 45% in 2005").waitFor(); await mentor.getByText(X("Beta")).first().waitFor();
});
await step(st, "the student sees no AI result, and it is not released by itself", async () => {
  await st.goto(`${BASE}/student/homework/${good}`); const text = await st.locator("body").innerText(); ok(!/Estimated|A clear position/.test(text), "shown before the mentor"); ok(sub(good).status === "submitted" && sql(`select count(*) from assessment_releases r join submission_assessments a on a.id=r.assessment_id where a.submission_id='${sub(good).id}'`) === "0", "released");
});
await step(mentor, "the mentor corrects one criterion; the AI's marks and the mentor's are both kept", async () => {
  await open(good); const d = dialog(mentor), scope = await d.count() ? d : mentor.locator("body"); const boxes = scope.locator("select[aria-label]"); await scope.locator("summary").filter({ hasText: T("Correct the marks by criterion (optional)") }).click(); await boxes.first().waitFor(); await boxes.first().selectOption("5"); await scope.getByRole("button", { name: X("Use these marks") }).click();
  await scope.locator('button[type="submit"]').last().click(); await until("the review", () => sub(good).status === "reviewed");
  const rows = JSON.parse(sql(`select json_agg(json_build_object('s', source, 'c', items->'q1'->'criteria', 'by', by_criteria) order by version) from submission_assessments where submission_id='${sub(good).id}'`)); const one = rows.find((r) => r.s === "ai"), two = rows.find((r) => r.s === "mentor");
  ok(one && two && Number(one.c[0].band) !== 5 && Number(two.c[0].band) === 5 && Number(two.c[1].band) === Number(one.c[1].band), JSON.stringify(rows).slice(0, 330)); return `AI ${one.c[0].band}, mentor ${two.c[0].band}`;
});
await step(st, "the student sees the mentor's marks, not called an official score", async () => {
  await st.goto(`${BASE}/student/homework/${good}`); await st.getByText(/Not an official IELTS score/).first().waitFor(); ok(!/example\.supabase|AI estimate, not calibrated/.test(await st.locator("body").innerText()), "called an AI estimate");
});
await step(mentor, "Task 1 whose chart cannot be read: no invented mark, the mentor is told and marks it", async () => {
  bad = await task("blurred", "The blurred chart shows how people travelled to work. Write a report of at least 150 words."); await answer(st, bad, [REPORT]);
  const a = await until("the AI's answer", () => ai(bad), 100000); ok(a.band == null && a.flags.includes("visual_unreadable") && a.items.q1?.band == null && !(a.items.q1?.criteria ?? []).length, JSON.stringify(a).slice(0, 300)); ok(sub(bad).status === "submitted", "closed without the mentor");
  await open(bad); await mentor.getByText(T("What the AI read in the picture:")).waitFor({ timeout: 1500 }).then(() => { throw new Error("says it read it"); }, () => {}); ok(!(await mentor.getByRole("button", { name: X("Approve and release") }).count()), "can be approved without a mark");
});
await step(jamy, "Jamy: how far the AI is from the mentors; switching off stops it", async () => {
  await jamy.goto(`${BASE}/platform/ai`); await jamy.getByRole("heading", { name: T("The AI beside the mentors") }).waitFor(); await row().getByRole("button", { name: X("Switch off") }).click(); await dialog(jamy).locator('[name="reason"]').fill("QA is finished with the beta"); await dialog(jamy).getByRole("button", { name: X("Save") }).click(); await until("switching off", () => sql(`select is_current from assessment_engines where version='${V}'`) === "f");
});

// ------------------------------------------------ unused uploads
const old = `${center}/${crypto.randomUUID()}.png`, used = sql(`select f.path from assignment_files f join assignments a on a.id=f.assignment_id where a.title='BQ chart ${RUN}'`), there = (n) => sql(`select count(*) from storage.objects where bucket_id='homework-files' and name='${n}'`) === "1";
const night = async () => { const r = await fetch(`${BASE}/api/assessments/dispatch`, { method: "POST", headers: { authorization: `Bearer ${process.env.ASSESSMENT_DISPATCH_SECRET}`, "content-type": "application/json" }, body: '{"task":"retention"}' }); ok(r.status === 200, `answered ${r.status}`); return (await r.json()).unused; };
await step(jamy, "unused uploads: found at night, listed for Jamy, not deleted while that is off", async () => {
  const { error } = await service.storage.from("homework-files").upload(old, new Blob([picture], { type: "image/png" }), { contentType: "image/png" }); if (error) throw error;
  sql(`update storage.objects set created_at = now() - interval '60 days' where bucket_id='homework-files' and name in ('${old}', '${used}')`); const r = await night(); ok(r.found >= 1 && r.removed === 0, JSON.stringify(r));
  ok(sql(`select string_agg(name, ',') from storage_cleanup where name in ('${old}', '${used}')`) === old, "the wrong file is listed"); sql(`update storage_cleanup set found_at = now() - interval '8 days' where name='${old}'`); ok((await night()).removed === 0 && there(old), "deleted while off");
  await jamy.goto(`${BASE}/platform`); await jamy.getByText(T("Only listed, nothing is deleted")).waitFor(); await jamy.getByRole("cell", { name: T("Homework pictures and files") }).waitFor();
});
await step(jamy, "Jamy switches deleting on: the unused file goes, the one in homework stays", async () => {
  await jamy.getByRole("button", { name: X("Start deleting") }).first().click(); await dialog(jamy).getByRole("button", { name: X("Start deleting") }).last().click(); await until("the switch", () => sql("select delete_on from storage_cleanup_settings") === "t");
  const r = await night(); ok(r.removed >= 1 && !there(old) && there(used), JSON.stringify(r)); ok(sql(`select status from storage_cleanup where name='${old}'`) === "deleted", "not written down"); ok((await service.storage.from("homework-files").download(used)).data, "the used file cannot be opened"); return JSON.stringify(r);
});
// as it was
sql(`update storage_cleanup_settings set delete_on=false; update ai_beta_centers set scopes='{}' where center_id='${center}'; delete from center_ai_limits where center_id='${center}'; update centers set assessment_enabled=${enabled === "t"} where id='${center}'; update assessment_engines set is_current = version = any (array(select split_part(x, '|', 1) from unnest(string_to_array('${current}', E'\\n')) x))`);
if (before) sql(`insert into center_ai_limits select * from jsonb_populate_record(null::center_ai_limits, '${before.replaceAll("'", "''")}'::jsonb)`);
await done();
