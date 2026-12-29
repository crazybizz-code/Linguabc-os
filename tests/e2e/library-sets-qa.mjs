// Library sets in a real browser, against the LOCAL stack only (tests/e2e/local-stack.sh, the app on :3100): import, review with
// notes, filters, homework, marking without any AI, answers and model answers shown by the mentor.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/library-sets-qa.mjs
// The files are made up (tests/ts/fixtures/library.mjs).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { LEVELS, SET_KINDS, setFile } from "../ts/fixtures/library.mjs";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", DB = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x)) throw new Error("local stack only");
if (!/@127\.0\.0\.1:/.test(DB)) throw new Error("local database only");
const OUT = process.env.QA_OUT ?? "/tmp/library-sets-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`;
const sql = (q) => execFileSync("psql", [DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const T = (en) => new RegExp([en, uz[en], ru[en]].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+")).join("|"));
let bad = 0, n = 0, shot = 0; const errors = [];
async function step(page, name, fn) {
  n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 400)}`); }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png`, fullPage: true }).catch(() => {});
}
const must = (ok, what) => { if (!ok) throw new Error(what); };
const see = (p, what, ms = 15000) => p.getByText(typeof what === "string" ? T(what) : what).first().waitFor({ timeout: ms });
const until = async (what, ok) => { for (let i = 0; i < 40; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 300)); } throw new Error(what); };

// ---------------------------------------------------------------- a centre without AI
const id = {};
for (const who of ["jamy", "mentor", "ali", "bek"]) {
  const { data, error } = await service.auth.admin.createUser({ email: `qa.set.${RUN}.${who}@linguabc.test`, password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${who}` } });
  if (error) throw error; id[who] = data.user.id;
}
sql(`insert into platform_admins (user_id) values ('${id.jamy}');
with c as (insert into centers (name, slug, assessment_enabled) values ('QA sets ${RUN}', 'qa-sets-${RUN}', false) returning id),
 m as (insert into memberships (center_id, user_id, role, status, full_name) select id, '${id.mentor}', 'mentor', 'active', 'QA mentor' from c returning id, center_id),
 s as (insert into memberships (center_id, user_id, role, status, full_name) select c.id, x.u::uuid, 'student', 'active', x.n from c, (values ('${id.ali}', 'QA Ali'), ('${id.bek}', 'QA Bek')) x(u, n) returning id, center_id, full_name),
 b as (insert into branches (center_id, name) select id, 'QA' from c returning id), k as (insert into courses (center_id, code, name) select id, 'QA', 'QA' from c returning id),
 g as (insert into groups (center_id, branch_id, course_id, mentor_id, name) select m.center_id, b.id, k.id, m.id, 'QA group' from m, b, k returning id, center_id),
 st as (insert into students (center_id, membership_id, full_name) select center_id, id, full_name from s returning id, center_id)
insert into enrollments (center_id, student_id, group_id, monthly_fee) select st.center_id, st.id, g.id, 0 from st, g`);
const spent = sql("select count(*) from ai_requests");

const browser = await chromium.launch();
async function signIn(who, mobile) {
  const c = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 } }), p = await c.newPage(); p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`)); p.on("dialog", (d) => d.accept());
  p.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(BASE)) errors.push(`${who}: ${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', `qa.set.${RUN}.${who}@linguabc.test`); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 }); return p;
}
const [jamy, mentor, ali, bek] = await Promise.all([signIn("jamy"), signIn("mentor"), signIn("ali", true), signIn("bek", true)]);
const api = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); await api.auth.signInWithPassword({ email: `qa.set.${RUN}.jamy@linguabc.test`, password: PASS });

// ---------------------------------------------------------------- import and review: all kinds, all levels
const nn = String(Number(RUN.slice(-2)) || 10).padStart(2, "0"), files = SET_KINDS.flatMap((k) => LEVELS.map((l) => setFile(k, l, nn)));
const F = (kind, level) => files.find((f) => f.material === kind && f.level === level), ref = (f) => sql(`select set_id from library_imports where external_id = '${f.external_id}'`);
const file = (f) => ({ name: `${f.external_id}.json`, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(f)) });
const choose = async (list) => { await jamy.goto(`${BASE}/platform/library`); await jamy.setInputFiles('input[name="files"]', list); await jamy.getByRole("button", { name: T("Check the files") }).click(); };
await step(jamy, "a wrong set is refused and the report says where", async () => {
  const x = structuredClone(F("grammar_set", "B1")); x.answers.q1.answer = 9; delete x.answers.q2; x.questions[3].hint = "x"; await choose([file(x)]); await see(jamy, /questions\.3: unknown field hint/);
  delete x.questions[3].hint; await choose([file(x)]); await see(jamy, /q1: the answer must be the position/); await see(jamy, /q2: no answer/); must(!ref(x), "saved");
});
await step(jamy, "42 sets, seven kinds at six levels, imported as drafts", async () => {
  for (const part of [files.slice(0, 21), files.slice(21)]) {
    await choose(part.map(file)); await see(jamy, "The files are correct. Nothing is saved yet.", 30000); await jamy.getByRole("button", { name: T("Import {n} as drafts") }).click(); await see(jamy, "Imported as drafts. Review each one before publishing it.", 30000);
  }
  must(sql(`select count(*) from library_imports i join library_sets s on s.id = i.set_id where s.status = 'draft' and i.external_id like '%-0${nn}'`) === "42", "42 drafts");
});
if (bad) { await browser.close(); console.log("the import does not work: the rest needs it"); process.exit(1); }
const mixed = F("mixed_set", "B1"), essay = F("writing_task", "B1"), email = F("writing_task", "A2"), grammar = F("grammar_set", "C2");
await step(jamy, "review: the text, the key, the notes and the model answer; then published", async () => {
  await jamy.goto(`${BASE}/platform/library/${mixed.external_id}`); await see(jamy, mixed.teacher_notes); await see(jamy, "Model answers"); await see(jamy, "Accepted:"); await see(jamy, "General English");
  await jamy.locator('input[type="checkbox"]').first().check(); await jamy.getByRole("button", { name: T("Mark as reviewed") }).click();
  const b = jamy.getByRole("button").filter({ hasText: new RegExp(`^\\s*(Publish|${uz.Publish}|${ru.Publish})\\s*$`) }); await b.waitFor(); await b.click(); await jamy.getByRole("button").filter({ hasText: T("Hide") }).waitFor();
});
await step(jamy, "listening waits for its recording; a draft can be deleted", async () => {
  await jamy.goto(`${BASE}/platform/library/${F("listening_section", "A1").external_id}`); await see(jamy, "Add the recording before publishing."); must(await jamy.locator('input[type="checkbox"]').count() === 0, "a review without a recording");
  await jamy.getByRole("button", { name: T("Delete") }).click(); await until("deleted", () => !ref(F("listening_section", "A1")));
});
for (const f of files) if (f !== mixed && f.material !== "listening_section") {
  const s = await api.rpc("library_review_state", { p_external_id: f.external_id }), r = await api.rpc("review_library_import", { p_external_id: f.external_id, p_fingerprint: s.data.fingerprint }), p = await api.rpc("set_library_set_status", { p_id: ref(f), p_status: "published" });
  if (r.error || p.error) throw new Error((r.error ?? p.error).message);
}

// ---------------------------------------------------------------- the mentor's Library
const cards = () => mentor.locator('a[href^="/homework/library/sets/"]').evaluateAll((a) => a.map((x) => x.innerText));
const browse = async (q) => { await mentor.goto(`${BASE}/homework/library?${q}`); await mentor.locator("form select").first().waitFor(); return cards(); };
await step(mentor, "mentor: filters by kind, level, course and topic", async () => {
  must((await browse("")).length === 12, "a few on the first page"); await see(mentor, "All {n} sets");
  const g = await browse(`kind=grammar_set&q=${nn}`); must(g.length === 6 && LEVELS.every((l) => g.some((x) => x.includes(l))), `grammar at every level: ${g.length}`);
  const c2 = await browse(`kind=set&level=C2&q=${nn}`); must(c2.length === 6 && c2.every((x) => x.includes("C2")), `C2: ${c2.length}`);
  const gt = await browse(`kind=writing_task&course=ielts_general&q=${nn}`); must(gt.length === 1 && gt[0].includes("General Training"), `General Training writing: ${gt.length}`);
  must((await browse("kind=set&q=made+up")).length === 24 && (await browse("kind=set&q=made+up&page=2")).length > 0, "a topic, two pages");
  await browse("kind=set&q=%25%22%2C)("); await see(mentor, "Library"); // signs that mean something to the database
});
await step(mentor, "mentor: the filter form works by hand", async () => {
  await mentor.goto(`${BASE}/homework/library`); await mentor.locator('select[name="kind"]').selectOption("vocabulary_set"); await mentor.locator('select[name="level"]').selectOption("A1"); await mentor.locator('select[name="course"]').selectOption("general");
  await mentor.getByRole("button", { name: T("Filter"), exact: true }).click(); await mentor.waitForURL(/kind=vocabulary_set.*level=A1/); await mentor.getByText(F("vocabulary_set", "A1").title).waitFor();
});
const set = async (f, only) => {
  await mentor.goto(`${BASE}/homework/library/sets/${ref(f)}`); await mentor.getByRole("button", { name: T("Set as homework") }).first().click(); const d = mentor.locator("dialog[open]");
  await d.locator('select[name="group_id"]').selectOption({ label: "QA group" }); if (only) { await d.locator('input[name="for"][value="students"]').check(); await d.getByLabel(only).check(); }
  await d.locator('button[type="submit"]').click(); const a = d.locator('a[href^="/homework/"]').first(); await a.waitFor(); return (await a.getAttribute("href")).split("/").pop();
};
let hw, hwEssay, hwEmail, hwGrammar;
await step(mentor, "mentor: reads a set without its key, sets it for the group", async () => {
  await mentor.goto(`${BASE}/homework/library/sets/${ref(mixed)}`); const html = await mentor.content(); must(!html.includes("QA-MODEL") && !html.includes(mixed.teacher_notes) && !html.includes(`the ${mixed.answers.q2.accepted[0]}`), "the key before setting it"); hw = await set(mixed);
});
await step(mentor, "mentor: an IELTS writing test, an A2 email for one student, C2 grammar", async () => {
  hwEssay = await set(essay); hwEmail = await set(email, "QA Ali"); hwGrammar = await set(grammar);
  must(sql(`select count(*) from submissions where homework_id = '${hwEmail}'`) === "1", "one student");
});
await step(mentor, "mentor: after setting it, the notes and the model answer are there", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.locator('a[href^="/homework/assignments/"]').first().click(); await see(mentor, mixed.teacher_notes); await see(mentor, "Model answers");
});

// ---------------------------------------------------------------- the students
const answers = (f) => Object.fromEntries(Object.entries(f.answers ?? {}).map(([k, v]) => [k, v.accepted?.[0] ?? v.answer]));
const fill = async (p, f, own) => { const a = { ...answers(f), ...own }; for (const [i, q] of f.questions.entries()) {
  const v = a[q.id], x = p.locator("fieldset").nth(i); if (v == null) continue;
  if (Array.isArray(v)) for (const y of v) await x.locator("label").nth(y).click(); else if (typeof v === "number") await x.locator("label").nth(v).click();
  else if (q.type === "tfng") await x.locator("label").nth({ true: 0, false: 1, not_given: 2 }[v]).click(); else if (q.type === "ynng") await x.locator("label").nth({ yes: 0, no: 1, not_given: 2 }[v]).click();
  else if (await x.locator("textarea").count()) await x.locator("textarea").fill(v); else await x.locator("input").first().fill(v); } };
const handIn = async (p) => { await p.getByRole("button", { name: T("Submit"), exact: true }).click(); await p.getByRole("button", { name: T("Confirm submit") }).click(); await p.locator("fieldset").first().waitFor({ state: "detached" }); };
await step(ali, "student on a phone: a mixed set, own words and right answers; no key in the page", async () => {
  const html = await (await ali.goto(`${BASE}/student/homework/${hw}`)).text(); for (const x of ["QA-MODEL", mixed.teacher_notes, "accepted"]) must(!html.includes(x), `the page has ${x}`);
  await fill(ali, mixed, { q7: "My own QA words about it." }); must(await ali.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than the phone"); await handIn(ali);
  await see(ali, "Your teacher will show the right answers when everyone has finished."); must(sql(`select score is null from submissions s join students x on x.id = s.student_id where homework_id = '${hw}' and x.full_name = 'QA Ali'`) === "t", "waits for the mentor");
});
await step(ali, "C2 grammar is marked at once, an A2 email is handed in", async () => {
  await ali.goto(`${BASE}/student/homework/${hwGrammar}`); await fill(ali, grammar); await handIn(ali); await see(ali, "100%");
  await ali.goto(`${BASE}/student/homework/${hwEmail}`); await ali.locator("textarea").first().fill("Dear Aziz, I was at home and I read a book. How are you?"); await handIn(ali);
});
await step(bek, "the timed writing test opens in the test screen with its figures", async () => {
  await bek.goto(`${BASE}/student/homework/${hwEssay}`); must(!(await bek.content()).includes("QA task on"), "the task before the start"); await bek.goto(`${BASE}/exam/homework/${hwEssay}`); await bek.getByRole("button", { name: T("Start the test") }).click(); await see(bek, /QA task on/); await see(bek, "QA figures");
  await bek.locator("textarea").first().fill("The chart shows two towns. ".repeat(30));
  await bek.getByRole("button", { name: T("Hand in") }).first().click(); await bek.getByRole("button", { name: T("Hand in") }).last().click();
  await until("handed in", () => sql(`select count(*) from submissions where homework_id = '${hwEssay}' and status = 'submitted'`) === "1");
});

// ---------------------------------------------------------------- marked by hand, answers when the mentor says so
await step(mentor, "mentor: marks the mixed set by hand, no AI", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: T("Review") }).last().click(); const d = mentor.locator("dialog[open]").last(); await d.waitFor(); await see(mentor, /My own QA words/);
  if (await d.locator('[name="score"]').count()) await d.locator('[name="score"]').fill("81"); if (await d.locator('textarea[name="feedback"]').count()) await d.locator('textarea[name="feedback"]').fill("QA well done");
  await d.getByRole("button", { name: T("Save review") }).click(); await until("a score", () => sql(`select count(*) from submissions where homework_id = '${hw}' and score = 81`) === "1");
});
await step(mentor, "mentor: open homework shows no button; after the deadline answers and model answers are two decisions", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await see(mentor, /You can show the answers after the deadline|Javoblarni muddat tugagach|Показать ответы можно после срока/); must(await mentor.getByRole("button", { name: T("Show the right answers") }).count() === 0, "a button before the end");
  sql(`update homework set due_at = now() - interval '1 minute' where id = '${hw}'`); await mentor.reload(); await mentor.getByRole("button", { name: T("Show the right answers") }).click(); await mentor.locator("dialog[open]").getByText(T("{n} students have not handed it in yet.")).waitFor();
  await mentor.locator("dialog[open]").locator('button[type="submit"]').click(); await see(mentor, "Hide the right answers"); await see(mentor, "Only teachers see the model answers.");
});
await step(ali, "student: 81%, the right answers, no model answer yet", async () => {
  await ali.goto(`${BASE}/student/homework/${hw}`); await see(ali, "81%"); await see(ali, "Accepted:"); must(!(await ali.content()).includes("QA-MODEL"), "the model answer");
});
await step(mentor, "mentor: shows the model answer; the student reads it, never the notes", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: T("Show the model answers") }).click(); await mentor.locator("dialog[open]").locator('button[type="submit"]').click(); await see(mentor, "Hide the model answers");
  await ali.reload(); await see(ali, "Model answers"); must((await ali.content()).includes("QA-MODEL") && !(await ali.content()).includes(mixed.teacher_notes), "the model answer only");
});
await step(bek, "a student who did not hand in sees neither", async () => { const html = await (await bek.goto(`${BASE}/student/homework/${hw}`)).text(); must(!/QA-MODEL|"accepted/.test(html), "answers"); });

// ---------------------------------------------------------------- pictures, documents and recordings (0110)
const wav = (() => { const m = 16000 * 3, b = Buffer.alloc(44 + m); b.write("RIFF"); b.writeUInt32LE(36 + m, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(m, 40); for (let i = 0; i < m / 2; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 5)), 44 + 2 * i); b.writeInt16LE(Number(RUN) % 30000, 44); return b; })();
const plan = readFileSync(new URL("../ts/fixtures/library-files/sports-centre-plan.png", import.meta.url)), pdf = Buffer.from(`%PDF-1.4\n% QA ${RUN}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`);
const media = [{ name: "qa-talk.wav", mimeType: "audio/wav", buffer: wav }, { name: "qa-plan.png", mimeType: "image/png", buffer: plan }, { name: "qa-form.pdf", mimeType: "application/pdf", buffer: pdf }];
const heard = setFile("listening_section", "B2", String((Number(nn) + 50) % 100).padStart(2, "0")), drawn = setFile("writing_task", "B1", String((Number(nn) + 51) % 100).padStart(2, "0"), "academic_1");
heard.recording = "qa-talk.wav"; heard.groups[0].image = { file: "qa-plan.png", alt: "QA plan of a sports centre with rooms A, B and C." }; heard.files = [{ file: "qa-form.pdf", name: "QA form" }]; delete drawn.data; drawn.image = { ...heard.groups[0].image };
const objects = () => sql("select count(*) from storage.objects where bucket_id in ('library-files', 'library-audio') and (name like 'library/%' or name like 'sets/%')");
await step(jamy, "a set without its files, and a damaged file, are refused; a check stores nothing", async () => {
  const before = objects(); await choose([file(heard)]); await see(jamy, /qa-talk\.wav: choose this file/);
  await jamy.goto(`${BASE}/platform/library`); await jamy.setInputFiles('input[name="files"]', [file(heard), { ...media[1], buffer: Buffer.from("no picture") }]); await see(jamy, /qa-plan\.png: damaged/);
  await choose([file(heard), file(drawn), ...media]); await see(jamy, "The files are correct. Nothing is saved yet."); must(objects() === before, "a check stored files");
});
await step(jamy, "the sets with their files are imported, reviewed and published", async () => {
  await jamy.getByRole("button", { name: T("Import {n} as drafts") }).click(); await see(jamy, "Imported as drafts. Review each one before publishing it.", 30000);
  await jamy.goto(`${BASE}/platform/library/${heard.external_id}`); await jamy.locator('img[alt^="QA plan"]').first().waitFor(); await until("the picture", () => jamy.locator('img[alt^="QA plan"]').first().evaluate((i) => i.complete && i.naturalWidth === 640));
  await until("the recording", () => jamy.locator("audio").first().evaluate((a) => a.duration > 2.5 && a.duration < 3.5)); await see(jamy, "QA form");
  for (const f of [heard, drawn]) { await jamy.goto(`${BASE}/platform/library/${f.external_id}`); await jamy.locator('input[type="checkbox"]').first().check(); await jamy.getByRole("button", { name: T("Mark as reviewed") }).click(); const b = jamy.getByRole("button").filter({ hasText: new RegExp(`^\\s*(Publish|${uz.Publish}|${ru.Publish})\\s*$`) }); await b.click(); await jamy.getByRole("button").filter({ hasText: T("Hide") }).waitFor(); }
});
let hwHeard, hwDrawn;
await step(mentor, "mentor: sees the picture, the recording and the document, sets both", async () => {
  await mentor.goto(`${BASE}/homework/library/sets/${ref(heard)}`); await until("the picture", () => mentor.locator('img[alt^="QA plan"]').first().evaluate((i) => i.complete && i.naturalWidth === 640)); must(await mentor.locator("audio").count() === 1, "the player"); await see(mentor, "QA form");
  hwHeard = await set(heard, "QA Ali"); hwDrawn = await set(drawn);
});
await step(ali, "student on a phone: hears it, sees the plan, opens the document, is marked at once", async () => {
  await ali.goto(`${BASE}/student/homework/${hwHeard}`); await until("the recording", () => ali.locator("audio").first().evaluate((a) => a.duration > 2.5)); await ali.locator("audio").first().evaluate(async (a) => { a.muted = true; await a.play(); }); await until("it plays", () => ali.locator("audio").first().evaluate((a) => a.currentTime > 0.3));
  await until("the plan", () => ali.locator('img[alt^="QA plan"]').first().evaluate((i) => i.complete && i.naturalWidth === 640)); const link = ali.getByRole("link").filter({ hasText: "QA form" }), r = await ali.request.get(await link.getAttribute("href")); must(r.ok() && (await r.body()).toString().startsWith("%PDF"), "the document");
  must(await ali.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than the phone"); await fill(ali, heard); await handIn(ali); await see(ali, "100%");
});
await step(bek, "another student cannot open the files of work that is not theirs; the exam picture comes with the start", async () => {
  const c = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email: `qa.set.${RUN}.bek@linguabc.test`, password: PASS });
  const content = JSON.parse(sql(`select content from library_sets where id = '${ref(heard)}'`)), can = async (bucket, path) => !!(await c.storage.from(bucket).createSignedUrl(path, 60)).data?.signedUrl;
  must(!(await can("library-audio", content.library_audio)) && !(await can("library-files", content.files[0].path)) && !(await can("library-files", content.groups[0].image.path)), "a file that is not theirs");
  const up = await c.storage.from("library-files").upload(`library/${crypto.randomUUID()}.png`, new Blob([plan], { type: "image/png" })); must(up.error, "a student stored a Library file");
  await bek.goto(`${BASE}/exam/homework/${hwDrawn}`); await bek.getByRole("button", { name: T("Start the test") }).click(); await until("the picture", () => bek.locator('img[alt^="QA plan"]').first().evaluate((i) => i.complete && i.naturalWidth === 640));
});

// ---------------------------------------------------------------- three languages
for (const [lang, dict] of [["ru", ru], ["uz", uz]]) await step(mentor, `the Library in ${lang}`, async () => {
  await mentor.goto(`${BASE}/homework/library`); await mentor.getByRole("button", { name: lang, exact: true }).first().click(); await mentor.getByRole("heading", { name: dict["Practice sets"] }).waitFor();
  const text = await mentor.locator("main").innerText(); for (const k of ["Mixed skills", "All courses", "Practice sets"]) must(text.includes(dict[k]) && !text.includes(k), `${k} is not translated`);
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByText(dict["Right answers"]).first().waitFor();
});
await step(jamy, "no AI was asked, and no errors in any browser", async () => { must(sql("select count(*) from ai_requests") === spent, "AI requests"); must(!errors.length, [...new Set(errors)].join(" | ")); });
await browser.close(); console.log(bad ? `${bad} of ${n} FAILED (${OUT})` : `ALL ${n} PASSED (${OUT})`); process.exit(bad ? 1 : 0);
