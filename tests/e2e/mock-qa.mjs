// The online mock player from start to result: whole Reading (Academic and
// General Training) and Listening tests of 40 questions, the timer, the time
// running out, every recording played once and in order, coming back in the
// middle, leaving the screen, marking, and the result the family sees.
// LOCAL stack only, synthetic people only (see tests/e2e/homework/lib.mjs).
//   QA_OUT=<dir> node tests/e2e/mock-qa.mjs     (needs ffmpeg for the recordings)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createClient } from "@supabase/supabase-js";
import { signIn, step, ok, sql, done, BASE, T, X } from "./homework/lib.mjs";
import { centreDay, centreTime } from "./dates.mjs";
import { listening, reading } from "../ts/fixtures/library.mjs";
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error("local stack only");
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const [am, st, parent] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.student@linguabc.test"), signIn("qa.parent@linguabc.test", true)]);
const RUN = String(Date.now()).slice(-5), CLIP = 6, lit = (o) => `'${JSON.stringify(o).replaceAll("'", "''")}'`;
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1");
const [ALI, NAME] = sql("select s.id||'|'||s.full_name from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test' limit 1").split("|");
const until = async (what, fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`waited for ${what}`); };

// ---------------------------------------------------------------- the tests
const dir = mkdtempSync(`${tmpdir()}/mock-qa-`);
const mp3 = (i) => { const f = `${dir}/${i}.mp3`; execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${300 + i * 100}:duration=${CLIP}`, "-ac", "1", "-b:a", "48k", f]); return readFileSync(f); };
async function library(skill, name, course) {
  const f = (skill === "reading" ? reading : listening)(RUN.slice(-2), `${name[0]}${RUN.slice(-3)}`), id = crypto.randomUUID(), transcripts = {};
  const sections = await Promise.all(f.sections.map(async ({ speakers, script, ...s }, i) => {
    if (skill === "reading") return s;
    void speakers; transcripts[s.id] = script; const path = `tests/${id}/${crypto.randomUUID()}.mp3`;
    const { error } = await service.storage.from("library-audio").upload(path, mp3(i), { contentType: "audio/mpeg" }); if (error) throw error;
    return { ...s, audio_path: path };
  }));
  sql(`insert into library_tests (id, skill, title, level, status, course, sections, question_count, published_at) values ('${id}', '${skill}', 'MQ ${name} ${RUN}', 'B2', 'published', '${course}', ${lit(sections)}, 40, now());
       insert into library_test_keys (test_id, answers, transcripts) values ('${id}', ${lit(f.answers)}, ${lit(transcripts)})`);
  return { id, title: `MQ ${name} ${RUN}`, key: f.answers, questions: sections.flatMap((s) => s.questions), sizes: sections.map((s) => s.questions.length) };
}
const [ac, gt, li] = await Promise.all([library("reading", "academic", "ielts_academic"), library("reading", "general", "ielts_general"), library("listening", "listening", "ielts_academic")]);

// ---------------------------------------------------------------- the player
// Notes what every Audio object of the page does (the player keeps its one outside the DOM).
await st.addInitScript(() => {
  window.__heard = []; const A = window.Audio;
  window.Audio = function (...a) { const el = new A(...a); for (const e of ["playing", "ended", "error", "pause"]) el.addEventListener(e, () => window.__heard.push({ e, src: el.src.split("?")[0].split("/").pop(), at: el.currentTime, t: Date.now() })); return el; };
});
// first: the question to wait for; somebody who comes back to a recording lands on the part that plays by now, not on question 1
const begin = async (session, skill, first = "#q-1") => { await st.goto(`${BASE}/exam/${session}/${skill}`); await st.getByRole("button", { name: /start the test/ }).click(); await st.locator(first).first().waitFor({ timeout: 20000 }); };
const clock = async () => { const [m, s] = (await st.locator("header p.tabular-nums, header .tabular-nums p").first().innerText()).trim().split(":").map(Number); return m * 60 + s; };
/** Answers question n: right, or wrong on purpose. */
async function answer(test, n, right) {
  const q = test.questions[n - 1], k = test.key[q.id], box = st.locator(`#q-${n}`);
  if (!(await box.count())) await st.locator("footer").getByRole("button", { name: String(n), exact: true }).click();
  if (q.type === "gap") return box.locator("input").fill(right ? k.accepted[0] : "nonsense");
  const list = q.type === "tfng" ? ["true", "false", "not_given"] : q.type === "ynng" ? ["yes", "no", "not_given"] : null, i = list ? list.indexOf(k.answer) : k.answer;
  const j = right ? i : (i + 1) % 3;
  if (await box.locator("select").count()) return box.locator("select").selectOption({ index: j + 1 });
  await box.locator("label").nth(j).click();
}
const attempt = (session, skill) => JSON.parse(sql(`select row_to_json(a) from mock_attempts a where mock_session_id='${session}' and student_id='${ALI}' and skill='${skill}'`) || "null");
const result = (session) => JSON.parse(sql(`select row_to_json(r) from mock_result_scores r where mock_session_id='${session}' and student_id='${ALI}'`) || "null");
const send = async () => { await st.locator("footer").getByRole("button", { name: "Submit", exact: true }).click(); const box = st.locator("div.fixed").last(); const said = await box.innerText(); await box.getByRole("button", { name: "Submit", exact: true }).click(); await st.getByText("Your answers have been submitted").waitFor(); return said; };
const wrong = (n, from) => n >= from; // the last ones are wrong

// ---------------------------------------------------------------- the walk
let A, B, C;
await step(am, "staff: creates an online mock and chooses the Reading and the Listening test", async () => {
  await am.goto(`${BASE}/mocks`); await am.getByRole("button", { name: T("Create mock session") }).first().click();
  const d = am.locator("dialog[open]").last(), tk = `${centreDay()}T${centreTime()}`;
  await d.locator('[name="name"]').fill(`MQ mock ${RUN}`); const g = d.locator('[name="group_id"]'), names = await g.locator("option").allInnerTexts();
  await g.selectOption({ index: names.findIndex((x) => x.includes(group)) }); await d.locator('[name="date"]').fill(tk.slice(0, 10)); await d.locator('[name="time"]').fill(tk.slice(11, 16));
  await d.getByRole("button", { name: T("Create mock session") }).last().click();
  A = await until("the mock", () => sql(`select id from mock_sessions where name='MQ mock ${RUN}'`));
  await am.goto(`${BASE}/mocks/${A}`);
  for (const t of [ac, li]) await am.locator("select").filter({ has: am.locator("option", { hasText: t.title }) }).first().selectOption({ value: t.id });
  await am.getByRole("button", { name: T("Save tests") }).click(); await until("the tests", () => sql(`select reading_test_id is not null and listening_test_id is not null from mock_sessions where id='${A}'`) === "t");
  // two more of the same kind, for General Training and for coming back
  for (const [set, test] of [[(x) => (B = x), gt.id], [(x) => (C = x), ac.id]]) {
    const id = crypto.randomUUID(); set(id);
    sql(`insert into mock_sessions (id, center_id, group_id, name, scheduled_at, modules, exam, status, reading_test_id, listening_test_id)
           select '${id}', center_id, group_id, name || '${test === gt.id ? " GT" : " again"}', scheduled_at + interval '1 minute', modules, exam, 'scheduled', '${test}', listening_test_id from mock_sessions where id='${A}';
         insert into mock_results (center_id, mock_session_id, student_id) select center_id, '${id}', student_id from mock_results where mock_session_id='${A}' on conflict do nothing`);
  }
});

await step(st, "Reading: full screen, 60 minutes, three passages, 40 questions; every answer saved by itself", async () => {
  await st.goto(`${BASE}/student/mocks`); await st.locator(`a[href="/exam/${A}/reading"]`).waitFor(); await begin(A, "reading");
  ok(await st.evaluate(() => !!document.fullscreenElement), "not full screen"); const t0 = await clock(), w0 = Date.now(); ok(t0 > 3580 && t0 <= 3600, `timer ${t0}`);
  ok(await st.locator("footer").getByRole("button", { name: /^\d+$/ }).count() === 40, "not 40 questions");
  for (let n = 1; n <= 40; n++) await answer(ac, n, !wrong(n, 32));
  await st.locator("#q-40").getByRole("button", { name: /Review/ }).click();
  await until("40 saved answers", () => Object.keys(attempt(A, "reading").answers).length === 40); await st.waitForTimeout(4000);
  const t1 = await clock(), passed = (Date.now() - w0) / 1000; ok(passed >= 4 && Math.abs(t0 - t1 - passed) <= 2, `the timer went ${t0 - t1} s in ${passed} s`);
  return `timer ${t0} → ${t1} s`;
});
await step(st, "Reading: hands in, says how many are answered; 31 of 40 right, estimated 7.0", async () => {
  const said = await send(); ok(/answered 40 of 40/.test(said) && /1 are marked for review/.test(said), said);
  const a = attempt(A, "reading"), r = result(A); ok(a.raw_score === 31 && a.total === 40 && a.submitted_at, JSON.stringify([a.raw_score, a.total]));
  ok(r.reading_raw === 31 && r.reading_total === 40 && r.reading_course === "ielts_academic" && r.reading_band === 7, JSON.stringify(r));
  await st.goto(`${BASE}/exam/${A}/reading`); await st.getByRole("button", { name: /start the test/ }).click(); await st.getByText(/already finished/).waitFor();
});
await step(st, "Listening: four recordings play once each, in order, with no pause or replay; 40 questions, then two minutes", async () => {
  await begin(A, "listening"); ok(await st.locator("footer").getByRole("button", { name: /^\d+$/ }).count() === 40, "not 40 questions"); ok(!(await st.locator("audio").count()), "a player with controls on the page");
  for (let n = 1; n <= 40; n++) await answer(li, n, !wrong(n, 36));
  await st.getByText("The recording has finished").waitFor({ timeout: 60000 });
  const heard = await st.evaluate(() => window.__heard), files = JSON.parse(sql(`select jsonb_path_query_array(sections, '$[*].audio_path') from library_tests where id='${li.id}'`)).map((p) => p.split("/").pop());
  ok(JSON.stringify(heard.filter((x) => x.e === "playing").map((x) => x.src)) === JSON.stringify(files) && JSON.stringify(heard.filter((x) => x.e === "ended").map((x) => x.src)) === JSON.stringify(files), JSON.stringify(heard));
  for (const f of files) { const [p, e] = ["playing", "ended"].map((k) => heard.find((x) => x.e === k && x.src === f)); ok(p.at < 0.5 && e.at > CLIP - 0.5 && e.t - p.t > (CLIP - 1) * 1000, `cut: ${JSON.stringify([p, e])}`); }
  const left = await clock(); ok(left > 100 && left <= 120, `review time ${left}`); await st.getByText("checking time left").waitFor();
  return `${files.length} recordings of ${CLIP} s, ${left} s to check`;
});
await step(st, "Listening: hands in; 35 of 40 right, estimated 8.0", async () => {
  await send(); const r = result(A); ok(r.listening_raw === 35 && r.listening_total === 40 && r.listening_band === 8, JSON.stringify(r));
  await st.goto(`${BASE}/student/progress`); ok(!(await st.getByText(`MQ mock ${RUN}`, { exact: true }).count()), "seen before it was sent");
});
await step(st, "Reading, General Training: the time runs out while answering; the answers so far are handed in and marked", async () => {
  // the attempt was started 60 minutes ago but for 14 seconds
  sql(`insert into mock_attempts (center_id, mock_session_id, student_id, skill, test_id, started_at, deadline_at) select center_id, id, '${ALI}', 'reading', '${gt.id}', now() - interval '59 minutes 46 seconds', now() + interval '14 seconds' from mock_sessions where id='${B}'`);
  await begin(B, "reading"); ok(await clock() <= 14, "the server's deadline is not used");
  for (let n = 1; n <= 8; n++) await answer(gt, n, true);
  await st.getByText("Your answers have been submitted").waitFor({ timeout: 25000 });
  const a = attempt(B, "reading"), r = result(B); ok(a.submitted_at && a.raw_score === 8 && !a.disqualified_at, JSON.stringify([a.raw_score, a.disqualified_at]));
  ok(r.reading_raw === 8 && r.reading_course === "ielts_general" && r.reading_band === 2.5, JSON.stringify(r)); return "8 of 40 kept";
});
await step(st, "Listening: coming back goes on where the recording is by now, never from the start", async () => {
  sql(`insert into mock_attempts (center_id, mock_session_id, student_id, skill, test_id, started_at, deadline_at) select center_id, id, '${ALI}', 'listening', '${li.id}', now() - interval '${CLIP + 3 + 1} seconds', now() + interval '30 minutes' from mock_sessions where id='${C}'`);
  await begin(C, "listening", '[id^="q-"]:visible'); const first = await until("a recording", () => st.evaluate(() => window.__heard.find((x) => x.e === "playing")), 15000);
  const second = JSON.parse(sql(`select sections->1->'audio_path' from library_tests where id='${li.id}'`)).split("/").pop(); ok(first.src === second || first.at > 0.5, `starts again: ${JSON.stringify(first)}`);
  return `part 2 at ${first.at.toFixed(1)} s`;
});
await step(st, "leaving full screen ends the part with 0, staff see why, and it cannot be started again", async () => {
  await answer(li, 1, true); await st.evaluate(() => document.exitFullscreen()); await st.getByText("You have been removed from the test").waitFor();
  const a = await until("the removal", () => { const x = attempt(C, "listening"); return x.disqualified_at && x; }); ok(a.raw_score === 0 && a.disqualify_reason === "left_fullscreen" && result(C).listening_band === 0, JSON.stringify(a));
  ok(await st.evaluate(() => window.__heard.at(-1).e === "pause"), "the recording goes on"); await st.goto(`${BASE}/exam/${C}/listening`); await st.getByRole("button", { name: /start the test/ }).click(); await st.getByText(/removed from this part/).waitFor();
});
await step(am, "staff: see the right answers beside the band, add Writing and Speaking, and send", async () => {
  am.on("dialog", (d) => d.accept());
  for (const [id, raw] of [[A, "31/40"], [B, "8/40"]]) {
    await am.goto(`${BASE}/mocks/${id}`); await am.getByText(raw).first().waitFor(); await am.getByText(T("Practice results of this centre, not official IELTS results. Reading and Listening bands are estimated from the right answers; Writing and Speaking bands are given by the teacher.")).waitFor();
    ok((await am.getByText(T("General Training Reading: read the right answers first. The band is Jamy's approximation; the real conversion changes with every test and only an official IELTS test gives a score.")).count() > 0) === (id === B), "General Training note");
    for (const s of ["writing", "speaking", ...(id === B ? ["listening"] : [])]) await am.locator(`select[aria-label*="${NAME}"]`).filter({ has: am.locator("option") }).nth({ listening: 1, writing: 2, speaking: 3 }[s]).selectOption({ label: "6.0" });
    await am.getByRole("button", { name: X("Save results") }).click(); await until("saving", () => result(id).speaking_band === 6);
    await am.reload(); await am.getByRole("button", { name: T("Send results") }).first().click(); await until("sending", () => result(id).released_at);
  }
});
for (const [who, p, home] of [["student", st, "/student"], ["parent", parent, "/parent"]]) await step(p, `${who}: right answers first, then a practice band that is not called an IELTS result`, async () => {
  await p.goto(`${BASE}${home}/progress`); const row = p.getByRole("row").filter({ hasText: `MQ mock ${RUN}` }); await row.first().waitFor(); const text = (await row.allInnerTexts()).join(" | ");
  ok(/31\/40 · ≈7\.0/.test(text) && /35\/40 · ≈8\.0/.test(text) && /8\/40 · ≈2\.5/.test(text), text); await p.getByText(T("Practice results of this centre, not official IELTS results. Reading and Listening bands are estimated from the right answers; Writing and Speaking bands are given by the teacher.")).first().waitFor();
  await p.getByText(T("General Training Reading: read the right answers first. The band is Jamy's approximation; the real conversion changes with every test and only an official IELTS test gives a score.")).first().waitFor();
  ok(!/IELTS band|IELTS score [0-9]/i.test(await p.locator("main, body").first().innerText()), "called an IELTS band");
});
await done();
