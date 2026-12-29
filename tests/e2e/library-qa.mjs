// The library import in a real browser, on the local stack
// (tests/e2e/local-stack.sh, the app on :3100) or on staging (target.mjs): who gets in, check, import,
// review, publish, homework that outlives its library item, no key in a page.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/library-qa.mjs
// The files are made up (tests/ts/fixtures/library.mjs) and no AI is called.
import { createRequire } from "node:module";
import { API, BASE, sql, tidy } from "./target.mjs";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { article, general, listening, podcast, reading } from "../ts/fixtures/library.mjs";
import { uz } from "../../src/i18n/uz.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const OUT = process.env.QA_OUT ?? "/tmp/library-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`;
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const T = (en) => new RegExp([en, uz[en]].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+")).join("|"));
let bad = 0, n = 0, shot = 0; const errors = [];
async function step(page, name, fn) {
  n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 400)}`); }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png`, fullPage: true }).catch(() => {});
}
const must = (ok, what) => { if (!ok) throw new Error(what); };
const see = (p, what, ms = 15000) => p.getByText(typeof what === "string" ? T(what) : what).first().waitFor({ timeout: ms });

// ---------------------------------------------------------------- people
const id = {};
for (const who of ["jamy", "owner", "mentor", "student"]) {
  const { data, error } = await service.auth.admin.createUser({ email: `qa.lib.${RUN}.${who}@linguabc.test`, password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${who}` } });
  if (error) throw error; id[who] = data.user.id;
}
sql(`insert into platform_admins (user_id) values ('${id.jamy}');
with c as (insert into centers (name, slug) values ('QA library ${RUN}', 'qa-library-${RUN}') returning id),
 o as (insert into memberships (center_id, user_id, role, status, full_name) select id, '${id.owner}', 'owner', 'active', 'QA owner' from c),
 m as (insert into memberships (center_id, user_id, role, status, full_name) select id, '${id.mentor}', 'mentor', 'active', 'QA mentor' from c returning id, center_id),
 s as (insert into memberships (center_id, user_id, role, status, full_name) select id, '${id.student}', 'student', 'active', 'QA student' from c returning id, center_id),
 b as (insert into branches (center_id, name) select id, 'QA' from c returning id), k as (insert into courses (center_id, code, name) select id, 'QA', 'QA' from c returning id),
 g as (insert into groups (center_id, branch_id, course_id, mentor_id, name) select m.center_id, b.id, k.id, m.id, 'QA group' from m, b, k returning id, center_id),
 st as (insert into students (center_id, membership_id, full_name) select center_id, id, 'QA student' from s returning id, center_id)
insert into enrollments (center_id, student_id, group_id, monthly_fee) select st.center_id, st.id, g.id, 0 from st, g`);

process.on("exit", () => tidy(id.jamy));   // also when the walk breaks off
const browser = await chromium.launch();
async function signIn(who, mobile) {
  const c = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 } }), p = await c.newPage(); p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`)); p.on("dialog", (d) => d.accept());
  p.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(BASE)) errors.push(`${who}: ${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', `qa.lib.${RUN}.${who}@linguabc.test`); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 }); return p;
}
const [jamy, owner, mentor, student] = await Promise.all([signIn("jamy"), signIn("owner"), signIn("mentor"), signIn("student", true)]);

// ---------------------------------------------------------------- the files
// numbers from 60 on: real content on staging keeps its own
let free = 60 + Number(RUN.slice(-2)) % 39; const taken = (x) => sql(`select exists (select 1 from library_imports where external_id ~ '-(${x}|${x + 1})$')`) === "t";
for (let i = 0; i < 39 && taken(free); i++) free = free >= 98 ? 60 : free + 1;
const d = String(free), A = article(d, "B1", `a${RUN}`), G = general(String(free + 1), `g${RUN}`), P = podcast(d, "A2", `p${RUN}`), R = reading(d, `r${RUN}`), L = listening(d, `l${RUN.slice(-3)}`);
const file = (f, name = `${f.external_id}.json`) => ({ name, mimeType: "application/json", buffer: Buffer.from(typeof f === "string" ? f : JSON.stringify(f)) });
const choose = async (...files) => { await jamy.goto(`${BASE}/platform/library`); await jamy.setInputFiles('input[name="files"]', files); await jamy.getByRole("button", { name: T("Check the files") }).click(); };
const rows = () => Number(sql("select (select count(*) from library_items) + (select count(*) from library_tests)"));
const before = rows();

for (const [who, p] of [["owner", owner], ["mentor", mentor], ["student", student]]) await step(p, `${who}: the import does not exist for them`, async () => {
  const html = await (await p.goto(`${BASE}/platform/library`)).text(); must(await p.locator('input[type="file"]').count() === 0, "an upload field");
  must(!T("Import files").test(html), "the page"); must(!/href="\/platform/.test(html), "a link to it");
});
await step(jamy, "a wrong file refuses the batch and says where", async () => {
  const x = structuredClone(P); x.answers.q1.answer = 9; delete x.answers.q2;
  await choose(file(A), file(x), file("{", "broken.json"));
  await see(jamy, "Nothing was imported. Correct the files marked below and check again."); await see(jamy, /q1: the answer must be the position/); await see(jamy, /q2: no answer/); await see(jamy, /not a JSON file/);
  must(await jamy.getByRole("button", { name: T("Import {n} as drafts") }).count() === 0, "an import button"); must(rows() === before, "something was saved");
});
await step(jamy, "a good batch: checked first, nothing saved", async () => {
  await choose(file(A), file(P), file(R), file(L)); await see(jamy, "The files are correct. Nothing is saved yet."); must(rows() === before, "something was saved");
});
await step(jamy, "imported as four drafts", async () => {
  await jamy.getByRole("button", { name: T("Import {n} as drafts") }).click(); await see(jamy, "Imported as drafts. Review each one before publishing it.");
  must(rows() === before + 4, "four rows"); must(sql(`select string_agg(distinct coalesce(i.status, t.status), ',') from library_imports l left join library_items i on i.id = l.item_id left join library_tests t on t.id = l.test_id where l.external_id like '%-${d}'`) === "draft", "not all drafts");
});
if (bad) { await browser.close(); console.log("the import does not work: the rest needs it"); process.exit(1); }
await step(jamy, "the same files again change nothing", async () => {
  await choose(file(A), file(P), file(R), file(L)); await see(jamy, "Already imported");
  must(await jamy.getByRole("button", { name: T("Import {n} as drafts") }).isDisabled(), "there is something to import"); must(rows() === before + 4, "rows");
});
await step(mentor, "mentor: a draft is not in the library", async () => {
  await mentor.goto(`${BASE}/homework/library/jamy-${A.external_id}`); must(await mentor.getByText(A.title).count() === 0, "the draft opened");
});
const review = async (f) => {
  await jamy.goto(`${BASE}/platform/library/${f.external_id}`); must(await jamy.getByRole("button", { name: T("Publish"), exact: true }).count() === 0, "publish without a review");
  const boxes = jamy.locator('input[type="checkbox"]'), done = jamy.getByRole("button", { name: T("Mark as reviewed") }); await boxes.first().check();
  must(await done.isDisabled() === !!f.course, "a Reading test needs its kind confirmed, nothing else does"); if (f.course) await boxes.nth(1).check(); await done.click();
  const b = jamy.getByRole("button").filter({ hasText: new RegExp(`^\\s*(Publish|${uz.Publish})\\s*$`) }); await b.waitFor(); await b.click();
  await jamy.getByRole("button").filter({ hasText: T("Hide") }).waitFor();
};
await step(jamy, "article: read with its key, reviewed, published", async () => {
  await jamy.goto(`${BASE}/platform/library/${A.external_id}`); await see(jamy, /QA because q1/); for (const o of ["15 minutes", "A new library", "I agree", "5 km"]) await jamy.getByText(o, { exact: true }).first().waitFor();
  await review(A); must(sql(`select status from library_items where id = 'jamy-${A.external_id}'`) === "published", "status");
});
await step(jamy, "reading test: reviewed, published", async () => { await review(R); });
const rt = () => sql(`select test_id from library_imports where external_id = '${G.external_id}'`);
await step(jamy, "General Training: a file without its kind is refused, and Academic's shape too", async () => {
  const { course, ...none } = G; await choose(file(none), file({ ...G, course: "ielts_academic" }, "b.json")); await see(jamy, /course: say ielts_academic or ielts_general/); await see(jamy, /sections\.0\.passage/);
  must(course === "ielts_general" && !rt(), "something was saved");
});
await step(jamy, "General Training: imported, the report and the review say so, published", async () => {
  await choose(file(G)); await see(jamy, "The files are correct. Nothing is saved yet."); must(await jamy.locator("li").filter({ hasText: G.title }).filter({ hasText: "IELTS General Training" }).count() > 0, "the report does not say it");
  await jamy.getByRole("button", { name: T("Import {n} as drafts") }).click(); await see(jamy, "Imported as drafts. Review each one before publishing it.");
  await jamy.goto(`${BASE}/platform/library/${G.external_id}`); await see(jamy, "This is an IELTS General Training Reading test. 30 right answers of 40 are band 6.0."); await see(jamy, "QA text 3");
  await review(G); must(sql(`select course || status from library_tests where id = '${rt()}'`) === "ielts_generalpublished", "course and status");
});
await step(jamy, "General Training: changed to Academic after the review, it has to be reviewed again", async () => {
  await jamy.goto(`${BASE}/platform/library/${G.external_id}`); await jamy.getByRole("button", { name: T("Back to draft") }).click(); await jamy.getByRole("button", { name: T("Back to draft") }).waitFor({ state: "detached" });
  const save = async (to) => { await jamy.goto(`${BASE}/platform/tests/${rt()}`); await jamy.locator("select").filter({ has: jamy.locator('option[value="ielts_general"]') }).selectOption(to); await jamy.getByRole("button", { name: T("Save draft") }).last().click();
    for (let i = 0; i < 30 && sql(`select course from library_tests where id = '${rt()}'`) !== to; i++) await jamy.waitForTimeout(300); must(sql(`select course from library_tests where id = '${rt()}'`) === to, `not saved as ${to}`); };
  await save("ielts_academic"); await jamy.goto(`${BASE}/platform/library/${G.external_id}`); await see(jamy, "This is an IELTS Academic Reading test. 30 right answers of 40 are band 7.0."); await see(jamy, "To review");
  must(await jamy.getByRole("button", { name: T("Publish"), exact: true }).count() === 0, "published with the old review");
  await save("ielts_general"); await jamy.goto(`${BASE}/platform/library/${G.external_id}`); await jamy.getByRole("button").filter({ hasText: new RegExp(`^\\s*(Publish|${uz.Publish})\\s*$`) }).click(); await jamy.getByRole("button").filter({ hasText: T("Hide") }).waitFor();
});
await step(mentor, "General Training: set whole, 30 of 40 is 6.0 for the mentor", async () => {
  await mentor.goto(`${BASE}/homework/library/tests/${rt()}`); await see(mentor, "IELTS General Training"); await mentor.getByRole("button", { name: T("Set the whole test") }).click(); const dlg = mentor.locator("dialog[open]");
  await dlg.locator('select[name="group_id"]').selectOption({ label: "QA group" }); await dlg.locator('button[type="submit"]').click(); let h = "";
  for (let i = 0; i < 30 && !h; i++) { h = sql(`select h.id from homework h join assignments a on a.id = h.assignment_id where a.library_test_id = '${rt()}'`); if (!h) await mentor.waitForTimeout(300); }
  sql(`insert into submissions (center_id, homework_id, student_id, status, submitted_at, answers) select h.center_id, h.id, e.student_id, 'submitted', now(), (select jsonb_object_agg(x.key, coalesce(x.value->'answer', x.value->'accepted'->0)) from jsonb_each(k.answers) x where substr(x.key, 2)::int <= 30)
    from homework h join assignment_keys k on k.assignment_id = h.assignment_id join enrollments e on e.group_id = h.group_id where h.id = '${h}' on conflict (homework_id, student_id) do update set status = 'submitted', submitted_at = now(), answers = excluded.answers`);
  await mentor.goto(`${BASE}/homework/${h}`); await see(mentor, "Estimated practice band {band}"); must(/6\.0/.test(await mentor.locator("main").innerText()) && !/7\.0/.test(await mentor.locator("main").innerText()), "the band");
});
await step(jamy, "podcast and listening test wait for their recordings", async () => {
  for (const f of [P, L]) { await jamy.goto(`${BASE}/platform/library/${f.external_id}`); await see(jamy, "Before it can be published:"); must(await jamy.locator('input[type="checkbox"]').count() === 0, "a review without a recording"); }
});
await step(jamy, "the podcast editor keeps everything the file brought", async () => {
  const was = sql(`select app.library_fingerprint('jamy-${P.external_id}', null, false)`);
  await jamy.goto(`${BASE}/platform/podcasts/jamy-${P.external_id}`); const t = jamy.locator('input[maxlength="200"]:not([placeholder])').first(); await t.fill(`${P.title} x`); await t.fill(P.title);
  const at = sql(`select updated_at from library_items where id = 'jamy-${P.external_id}'`); await jamy.getByRole("button", { name: T("Save draft") }).last().click();
  for (let i = 0; i < 30 && sql(`select updated_at from library_items where id = 'jamy-${P.external_id}'`) === at; i++) await jamy.waitForTimeout(300);
  must(sql(`select updated_at from library_items where id = 'jamy-${P.external_id}'`) !== at, "not saved"); must(sql(`select app.library_fingerprint('jamy-${P.external_id}', null, false)`) === was, "saving changed the content");
});
await step(jamy, "the test editor too", async () => {
  const test = sql(`select test_id from library_imports where external_id = '${L.external_id}'`), was = sql(`select app.library_fingerprint(null, '${test}', false)`), at = sql(`select updated_at from library_tests where id = '${test}'`);
  await jamy.goto(`${BASE}/platform/tests/${test}`); const t = jamy.locator('input[maxlength="200"]:not([placeholder])').first(); await t.fill(`${L.title} x`); await t.fill(L.title); await jamy.getByRole("button", { name: T("Save draft") }).last().click();
  for (let i = 0; i < 30 && sql(`select updated_at from library_tests where id = '${test}'`) === at; i++) await jamy.waitForTimeout(300);
  must(sql(`select updated_at from library_tests where id = '${test}'`) !== at, "not saved"); must(sql(`select app.library_fingerprint(null, '${test}', false)`) === was, "saving changed the content");
});

// ---------------------------------------------------------------- homework
let hw;
await step(mentor, "mentor: sets the article as homework", async () => {
  await mentor.goto(`${BASE}/homework/library/jamy-${A.external_id}`); await mentor.getByRole("button", { name: T("Set as homework") }).first().click(); const dlg = mentor.locator("dialog[open]");
  await dlg.locator('select[name="group_id"]').selectOption({ label: "QA group" }); await dlg.locator('button[type="submit"]').click();
  for (let i = 0; i < 30 && !hw; i++) { hw = sql(`select h.id from homework h join assignments a on a.id = h.assignment_id where a.library_item_id = 'jamy-${A.external_id}'`); if (!hw) await mentor.waitForTimeout(300); }
  must(hw, "no homework");
});
const text = A.body.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean)[5];
const open = async () => {
  const seen = []; const on = async (r) => { if (r.url().startsWith(BASE)) seen.push(await r.text().catch(() => "")); }; student.on("response", on);
  await student.goto(`${BASE}/student/homework/${hw}`); await student.waitForLoadState("networkidle"); student.off("response", on);
  await see(student, new RegExp(text)); for (const o of ["15 minutes", "A new library", "I agree", "5 km"]) await student.locator("label, li").filter({ hasText: new RegExp(`^\\s*[A-D]\\s*${o}$`) }).first().waitFor();
  for (const secret of ["QA because", '"accepted"', '\\"accepted\\"', `the ${A.answers.q3.accepted[0]}`]) must(!seen.join("\n").includes(secret), `the page has ${secret}`);
};
await step(student, "student: text and whole options, no key in the page", open);
await step(jamy, "the article is hidden", async () => {
  await jamy.goto(`${BASE}/platform/library/${A.external_id}`); await jamy.getByRole("button").filter({ hasText: T("Hide") }).click(); await see(jamy, "Hidden");
  for (let i = 0; i < 20 && sql(`select status from library_items where id = 'jamy-${A.external_id}'`) !== "hidden"; i++) await jamy.waitForTimeout(200);
  must(sql(`select status from library_items where id = 'jamy-${A.external_id}'`) === "hidden", "status");
});
await step(student, "student: the homework is still all there", open);
await step(student, "student: hands it in and is marked", async () => {
  const c = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email: `qa.lib.${RUN}.student@linguabc.test`, password: PASS });
  const keys = await c.from("library_answer_keys").select("*"), mine = await c.from("assignment_keys").select("*"), imports = await c.from("library_imports").select("*"); must(!keys.data?.length && !mine.data?.length && !imports.data?.length, "a key or the import through the API");
  const r = await c.rpc("import_library_batch", { p_batch: crypto.randomUUID(), p_items: [{}], p_dry_run: false }); must(/forbidden/i.test(r.error?.message ?? ""), "the import through the API");
  const s = await c.rpc("save_submission", { p_homework: hw, p_answers: Object.fromEntries(A.questions.map((q) => [q.id, A.answers[q.id].accepted?.[0] ?? A.answers[q.id].answer])), p_submit: true }); must(!s.error, s.error?.message);
  const html = await (await student.goto(`${BASE}/student/homework/${hw}`)).text(); await see(student, "Your teacher will show the right answers when everyone has finished."); must(!/QA because|accepted/.test(html), "the key is in the page"); must(sql(`select score::int from submissions where homework_id = '${hw}'`) === "100", "score");
});
await step(mentor, "mentor: shows the right answers, only now the student sees them", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await see(mentor, "Students don't see the right answers yet."); await mentor.getByRole("button", { name: T("Show the right answers") }).click();
  await mentor.locator("dialog[open]").locator('button[type="submit"]').click(); await see(mentor, "Hide the right answers"); await student.reload(); await see(student, /QA because q1/);
});
await step(mentor, "mentor: opens the kept copy, and cannot set it again", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.locator('a[href^="/homework/library/"]').first().click(); await see(mentor, "No longer in the library. Homework that was set with it keeps this copy."); await see(mentor, new RegExp(text));
  must(await mentor.getByRole("button", { name: T("Set as homework") }).count() === 0, "an assign button");
});
await step(jamy, "the history shows who did what", async () => { await jamy.goto(`${BASE}/platform/library`); await see(jamy, "What happened in the library"); await see(jamy, "Reviewed"); must(sql(`select string_agg(action, ',' order by id) from library_events where external_id = '${A.external_id}'`) === "imported,reviewed,published,hidden", "events"); });
await step(student, "student: own practice is closed: no menu entry, no page, and the database refuses it", async () => {
  await student.goto(`${BASE}/student`); must(await student.locator('a[href^="/student/practice"]').count() === 0, "a link to practice"); must((await student.goto(`${BASE}/student/practice`)).status() === 404, "the page opens");
  const c = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email: `qa.lib.${RUN}.student@linguabc.test`, password: PASS });
  must(/permission denied/.test((await c.rpc("practice_library_item", { p_item: `jamy-${A.external_id}`, p_answers: {} })).error?.message ?? ""), "practice is answered"); must((await c.from("library_items").select("id")).data?.length === 0, "the student reads the Library");
});
await step(jamy, "no errors in any browser", async () => must(!errors.length, [...new Set(errors)].join(" | ")));
await browser.close(); console.log(bad ? `${bad} of ${n} FAILED (${OUT})` : `ALL ${n} PASSED (${OUT})`); process.exit(bad ? 1 : 0);
