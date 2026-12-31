// The mentor's approval (0111) in the browser: real pages, real actions, real functions, on the LOCAL stack only.
// The AI's marks are given by this script; no model is called and nothing is paid. Checks what the mentor, the academic
// manager, the student and the parent see, and what is stored.
//   bash supabase/local/up.sh; set -a; . ./.env.qa; set +a; npx next dev -p 3100     and in another shell
//   node tests/e2e/approval-qa.mjs [folder for screenshots]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require("/opt/node22/lib/node_modules/playwright/index.js"); }
const BASE = "http://localhost:3100", API = "http://localhost:54321", PASS = "Qa-pass-12345", OUT = process.argv[2];
if (OUT) mkdirSync(OUT, { recursive: true });
// QA_DB_URL: the full local stack (tests/e2e/local-stack.sh, with its env file); without it, supabase/local/up.sh
const DB = process.env.QA_DB_URL; if (DB && !/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error("local stack only");
const sql = (q) => (DB ? execFileSync("psql", [DB, "-X", "-qtA", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }) : execFileSync("su", ["postgres", "-c", "psql -X -qtA -v ON_ERROR_STOP=1 -d linguabc_local"], { input: q, encoding: "utf8" })).trim();
const json = (q) => JSON.parse(sql(`select coalesce(json_agg(x), '[]') from (${q}) x`));
const run = String(Date.now()).slice(-6), K = DB ? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : readFileSync(new URL("../../.env.qa", import.meta.url), "utf8").match(/PUBLISHABLE_KEY=(.+)/)[1];

// a throwaway centre with one of each
const users = {};
for (const r of ["mentor", "student", "parent", "academic_manager"]) {
  const e = `qa.${r.slice(0, 8)}.${run}@linguabc.test`;
  const x = await (await fetch(`${API}/auth/v1/signup`, { method: "POST", headers: { apikey: K, "content-type": "application/json" }, body: JSON.stringify({ email: e, password: PASS }) })).json();
  users[r] = { id: x.user?.id ?? x.id, e }; if (!users[r].id) throw new Error(JSON.stringify(x));
}
const one = (q) => sql(`${q} returning id`), c = one(`insert into centers (name, slug) values ('QA ${run}', 'qa-${run}')`);
const mem = Object.fromEntries(Object.entries(users).map(([r, u]) => [r, one(`insert into memberships (center_id, user_id, role, status, full_name) values ('${c}', '${u.id}', '${r}', 'active', 'QA ${r}')`)])), mm = mem.mentor;
const g = one(`insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values ('${c}', '${one(`insert into branches (center_id, name) values ('${c}', 'B')`)}', '${one(`insert into courses (center_id, name, code) values ('${c}', 'IELTS', 'IE')`)}', '${mm}', 'G', 10)`);
const st = one(`insert into students (center_id, full_name, membership_id, status) values ('${c}', 'QA Student', '${mem.student}', 'active')`);
sql(`insert into guardians (center_id, student_id, membership_id, full_name) values ('${c}', '${st}', '${mem.parent}', 'QA Parent'); insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values ('${c}', '${st}', '${g}', 100000, 'active', current_date - 60);
  update profiles set locale = 'en' where id in (${Object.values(users).map((u) => `'${u.id}'`)});
  update assessment_engines set is_current = true where version = 'assess-2026-12.3'`);
const TK = "00000000-0000-0000-0000-00000000abcd";
const W1 = ["Task Achievement", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"], W2 = ["Task Response", ...W1.slice(1)];
const SP = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"], LS = ["Task completion", "Fluency", "Vocabulary and grammar", "Pronunciation"], LW = ["Task completion", "Organisation", "Vocabulary", "Grammar and spelling"];
const names = { writing_general_t1: W1, writing_t2: W2 };
/** qs: [{task, type, m: 4 marks}] */
function work(title, { course = "ielts_general", exam = null, qs }) {
  const q = qs.map((x, i) => ({ id: `q${i + 1}`, type: x.type, prompt: `${title} question ${i + 1}`, marks: 10, ...(x.task ? { task: x.task } : {}) }));
  const type = qs[0].type, a = sql(`insert into assignments (center_id, title, skill, level, source, course, content, created_by, approved_by, approved_at, status) values ('${c}','${title}','${type === "speak" ? "speaking" : "writing"}','B1','upload','${course}','${JSON.stringify({ questions: q, ...(exam ? { exam } : {}) })}','${mm}','${mm}',now(),'approved') returning id`);
  sql(`insert into assignment_keys (assignment_id, center_id, answers) values ('${a}','${c}','{}')`);
  const h = sql(`insert into homework (center_id, assignment_id, group_id, due_at, assigned_by) values ('${c}','${a}','${g}',now()+interval '1 day','${mm}') returning id`);
  const ans = Object.fromEntries(q.map((x) => [x.id, x.type === "speak" ? `${c}/${h}/${st}/${x.id}-take0001.webm` : "Some people think that towns are better."]));
  sql(`insert into submissions (center_id, homework_id, student_id, status) select '${c}','${h}','${st}','not_started' on conflict do nothing; update submissions set answers='${JSON.stringify(ans)}', status='submitted', submitted_at=now() where homework_id='${h}'`);
  const s = sql(`select id from submissions where homework_id='${h}'`);
  sql(`delete from assessment_jobs where submission_id='${s}'`);
  const j = sql(`insert into assessment_jobs (center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at) select center_id,id,md5(answers::text),'processing',1,'${TK}',now()+interval '5 minutes',now() from submissions where id='${s}' returning id`);
  const ver = sql(`select engine_version from assessment_jobs where id='${j}'`);
  q.forEach((x, i) => { const lvl = course === "general", n = lvl ? (x.type === "speak" ? LS : LW) : x.type === "speak" ? SP : names[x.task];
    const it = { criteria: n.map((name, k) => ({ name, [lvl ? "mark" : "band"]: qs[i].m[k], comment: `AI on ${name}` })), feedback: `Feedback ${i + 1}.`, words: 60, ...(x.type === "speak" ? { transcript: "hello there" } : {}), ...(lvl ? {} : { band: Math.floor(qs[i].m.reduce((a, b) => a + b) / 2) / 2 }) };
    const r = sql(`set role service_role; select assessment_item_save('${j}','${TK}','${x.id}','${JSON.stringify(it)}')`); if (!/"ok": true/.test(r)) throw new Error(`${title}: ${r}`); });
  const r = sql(`set role service_role; select assessment_complete('${j}','${TK}','{"model":"synthetic"}')`); if (!/"assessment_id"/.test(r)) throw new Error(`${title}: ${r}`);
  return { h, s, ai: ai(s) };
}
const ai = (s) => json(`select id, band, final_score, items, exam, md5(to_jsonb(a)::text) as hash from submission_assessments a where submission_id='${s}' and source='ai'`)[0];
const versions = (s) => json(`select version, source, band, final_score, by_criteria, based_on is not null as based, (select kind from assessment_releases r where r.assessment_id=a.id) as kind from submission_assessments a where submission_id='${s}' order by version`);
const audits = (s) => json(`select l.action, l.new_data->>'kind' as kind, l.actor_user_id='${users.mentor.id}' as by_mentor from audit_log l where l.table_name='assessment_releases' and l.new_data->>'submission_id'='${s}' order by l.id`);

const b = await pw.chromium.launch(), signIn = async (e) => {
  const p = await (await b.newContext({ viewport: { width: 1360, height: 1000 } })).newPage(); p.setDefaultTimeout(30000);
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', e); await p.fill('input[name="password"]', PASS); await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/login/.test(u.pathname)); return p; };
const mentor = await signIn(users.mentor.e), todo = [], failed = []; let passed = 0;
const open = async (w, m) => { await m.goto(`${BASE}/homework/${w.h}`); await m.getByRole("button", { name: /^(Review|Edit review)$/ }).first().click(); const d = m.locator("dialog[open]").last(); await d.waitFor(); return d; };
const crit = (d) => d.locator("details").filter({ hasText: /Correct the marks by criterion|Mark by the criteria/ }).last();
const unfold = async (d) => { const x = crit(d); if (!(await x.evaluate((e) => e.open))) await x.locator("summary").first().click(); return x; };
const use = (d) => crit(d).getByRole("button", { name: "Use these marks" }).click();
const save = async (d) => { await d.getByRole("button", { name: "Save review" }).click(); const err = d.locator('form [role="alert"], [role="alert"]').filter({ hasText: /./ }); await d.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {}); return (await d.isVisible()) ? (await err.allInnerTexts()).join(" | ") : "saved"; };
const field = async (d, n) => { const x = d.locator(`input[name="${n}"]`); return (await x.count()) ? x.inputValue() : null; };
const eq = (a, z, what) => { if (JSON.stringify(a) !== JSON.stringify(z)) throw new Error(`${what}: ${JSON.stringify(a)}, not ${JSON.stringify(z)}`); };
/** What is released now, and that the AI's row did not change by one byte. */
const released = (w, kind, band, score, what = "released") => { const v = versions(w.s).filter((x) => x.kind).at(-1); eq([v?.kind, v?.band ?? null, v?.final_score], [kind, band, score], what); eq(ai(w.s).hash, w.ai.hash, "the AI's row"); return v; };
const step = (n, f) => todo.push(async () => { const m = await mentor.context().newPage(); m.setDefaultTimeout(8000);
  try { await f(m); passed++; console.log(`ok   ${n}`); } catch (e) { failed.push(n); console.log(`FAIL ${n}: ${String(e.message).slice(0, 500)}`); if (OUT) await m.screenshot({ path: `${OUT}/fail-${n.replace(/\W+/g, "-")}.png` }); } finally { await m.close(); } });
const sp = [["speaking_p1", 6], ["speaking_p1", 6], ["speaking_p2", 6.5], ["speaking_p3", 6.5]].map(([task, n]) => ({ type: "speak", task, m: [n, n, n, n] }));   // every criterion averages 6.25
const S4 = (n) => [n, n, n, n], wr = (a, z) => [{ type: "open", task: "writing_general_t1", m: S4(a) }, { type: "open", task: "writing_t2", m: S4(z) }];
const shown = {};

for (const [n, exam] of [["a timed Speaking test", "speaking"], ["Speaking homework, all parts", null]]) {
  step(`${n}: used with nothing changed`, async (m) => {
    const w = work(`S use ${exam}`, { exam, qs: sp }); if (!exam) shown.hw = w; const d = await open(w, m), x = await unfold(d);
    eq([w.ai.band, w.ai.final_score], [6, 69.44], "the AI's result"); eq((await x.locator("select").first().locator("option:checked").innerText()), "6.25 · AI", "shown as it is");
    if (OUT) await d.screenshot({ path: `${OUT}/speaking-form.png` });
    await use(d); eq([await field(d, "band"), await field(d, "score")], ["6", "69.44"], "the fields"); eq(await save(d), "saved", "save"); released(w, "approved", 6, 69.44); eq(versions(w.s).length, 1, "no copy");
  });
}
step("a form opened and saved", async (m) => { const w = work("S open", { exam: "speaking", qs: sp }), d = await open(w, m); await unfold(d); eq(await save(d), "saved", "save"); released(w, "approved", 6, 69.44); });
step("the approve button", async (m) => { const w = work("S approve", { exam: "speaking", qs: sp }), d = await open(w, m); await d.getByRole("button", { name: "Approve and release" }).click(); await d.getByText("Released to the student.").waitFor(); released(w, "approved", 6, 69.44); });
step("a criterion changed and changed back", async (m) => { const w = work("S back", { exam: "speaking", qs: sp }), d = await open(w, m), x = await unfold(d);
  await x.locator("select").first().selectOption("8"); eq(await field(d, "band"), "6.5", "worked out at once"); await x.getByRole("button", { name: "Back to the AI's marks" }).click(); eq([await field(d, "band"), await field(d, "score")], ["6", "69.44"], "the AI's again"); eq(await save(d), "saved", "save"); released(w, "approved", 6, 69.44); });
step("Writing 4.0 and 8.0: the exact percentage", async (m) => { const w = work("W tie", { exam: "writing", qs: wr(4, 8) }), d = await open(w, m); await unfold(d); await use(d); eq(await field(d, "score"), "66.67", "the score"); eq(await save(d), "saved", "save"); released(w, "approved", 6.5, 66.67); });
step("other criteria, the same percentage", async (m) => { const w = work("W same", { exam: "writing", qs: wr(6, 6) }), d = await open(w, m), s = (await unfold(d)).locator("select"); await s.nth(4).selectOption("7"); await s.nth(5).selectOption("5"); eq(await field(d, "score"), "66.67", "the score"); eq(await save(d), "saved", "save"); eq(released(w, "override", 6, 66.67).by_criteria, true, "the mentor's criteria"); });
step("only the band changed", async (m) => { const w = shown.band = work("W band", { exam: "writing", qs: wr(6, 6) }), d = await open(w, m); await unfold(d); await use(d); await d.locator('input[name="band"]').fill("7"); eq(await save(d), "saved", "save"); eq(released(w, "override", 7, 66.67).by_criteria, false, "no criteria of the mentor's"); });
step("the band cleared", async (m) => { const w = work("W clear", { exam: "writing", qs: wr(6, 6) }), d = await open(w, m); await d.locator('input[name="band"]').fill(""); await d.getByText("The band is empty. Give a band from 0 to 9.").first().waitFor(); if (!/The band is empty/.test(await save(d))) throw new Error("saved without a band"); eq(versions(w.s).filter((v) => v.kind).length, 0, "nothing released"); });
step("a criterion cleared", async (m) => { const w = work("W blank", { exam: "writing", qs: wr(6, 6) }), d = await open(w, m), s = (await unfold(d)).locator("select"); await s.nth(4).selectOption("8"); await s.nth(5).selectOption(""); await d.getByText("Some criteria have no mark.").first().waitFor(); if (OUT) await d.screenshot({ path: `${OUT}/half-a-form.png` });
  if (!/Some criteria have no mark/.test(await save(d))) throw new Error("half a form was saved"); eq(versions(w.s).length, 1, "nothing stored"); await s.nth(5).selectOption("8"); eq(await save(d), "saved", "whole again"); released(w, "override", 6.5, versions(w.s).at(-1).final_score); });
step("one criterion changed, then only the note", async (m) => { const w = shown.over = work("S over", { exam: "speaking", qs: sp }); let d = await open(w, m); await (await unfold(d)).locator("select").first().selectOption("8"); eq([await field(d, "band"), await field(d, "score")], ["6.5", "74.31"], "7, 6.25, 6.25, 6.25 by hand"); eq(await save(d), "saved", "save"); released(w, "override", 6.5, 74.31);
  d = await open(w, m); await d.getByText("The student has: band 6.5 · 74.31%").waitFor(); await d.locator('textarea[name="feedback"]').fill("Well done."); eq(await save(d), "saved", "the note"); eq(released(w, "override", 6.5, 74.31).by_criteria, true, "still the mentor's criteria"); });
step("General English: speaking and writing for the level", async (m) => { const w = work("G", { course: "general", qs: [{ type: "speak", m: S4(3) }, { type: "speak", m: S4(3.5) }, { type: "open", m: [3, 3.5, 2.5, 4] }] }), d = await open(w, m), x = await unfold(d); eq(await field(d, "band"), null, "no band"); await use(d); eq(await field(d, "score"), String(w.ai.final_score), "the score"); eq(await save(d), "saved", "save"); released(w, "approved", null, w.ai.final_score); eq(/Band/.test(await x.innerText().catch(() => "")), false, "no band"); });
step("one part of Speaking has no band", async (m) => { const w = shown.part = work("S part", { qs: [{ type: "speak", task: "speaking_p2", m: [6, 6, 6.5, 7] }] }), d = await open(w, m); eq([w.ai.band, await field(d, "band")], [null, null], "no band"); await d.getByRole("button", { name: "Approve and release" }).click(); await d.getByText("Released to the student.").waitFor(); released(w, "approved", null, w.ai.final_score); });
await Promise.all(Array.from({ length: 3 }, async () => { while (todo.length) await todo.shift()(); }));

// one result for everybody: the parent's list has a band for every result with one, also ordinary homework
const seen = async (who, path, w, has, not) => todo.push(async () => { const n = `${who} sees the final result: ${path(w)}`.slice(0, 90); try { const p = await sessions[who].context().newPage(); await p.goto(BASE + path(w)); const t = p.locator("body"); for (const x of has) await t.getByText(x).first().waitFor({ timeout: 20000 }); const text = await t.innerText(); for (const x of not) if (x.test(text)) throw new Error(`${x} is on the page`); if (OUT) await p.screenshot({ path: `${OUT}/${who}-${w.h.slice(0, 4)}.png`, fullPage: true }); await p.close(); passed++; console.log(`ok   ${n}`); } catch (e) { failed.push(n); console.log(`FAIL ${n}: ${String(e.message).slice(0, 300)}`); } });
const sessions = Object.fromEntries(await Promise.all(["student", "parent", "academic_manager"].map(async (r) => [r, await signIn(users[r].e)])));
const student = (w) => `/student/homework/${w.h}`, parent = () => "/parent/homework";
if (shown.band) { await seen("student", student, shown.band, [/Estimated practice band 7\.0/], [/band 6\.0/i, /Band 6\.0/]); await seen("parent", parent, shown.band, [/Estimated practice band 7\.0/, /Estimated practice band 6\.5/], []); }
if (shown.hw) await seen("parent", () => "/parent/homework", shown.hw, [/Speaking practice: criteria for this part, no Speaking band/], []);
if (shown.over) await seen("student", student, shown.over, [/Estimated practice band 6\.5/, /6\.25/, /Well done\./], [/band 6\.0/i]);
if (shown.part) await seen("student", student, shown.part, [/Fluency and Coherence/], [/Estimated practice band/, /estimated band/i]);
todo.push(async () => { const n = "the parent: ordinary Speaking homework has its band"; try { const p = await sessions.parent.context().newPage(); await p.goto(`${BASE}/parent/homework`); await p.locator("li").filter({ hasText: "S use null" }).getByText("Estimated practice band 6.0").waitFor(); await p.close(); passed++; console.log(`ok   ${n}`); } catch (e) { failed.push(n); console.log(`FAIL ${n}: ${String(e.message).slice(0, 300)}`); } });
await Promise.all(todo.map((f) => f()));
for (const [w, x] of [[shown.band, "The student has: band 7.0 · 66.67%"], [shown.over, "The student has: band 6.5 · 74.31%"]]) if (w) { const n = `the academic manager: ${x}`; try { const p = await sessions.academic_manager.context().newPage(), d = await open(w, p); await d.getByText(x).waitFor(); await p.close(); passed++; console.log(`ok   ${n}`); } catch (e) { failed.push(n); console.log(`FAIL ${n}: ${String(e.message).slice(0, 300)}`); } }
await b.close();
console.log(`${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0);
