// Batch 4: whole IELTS tests and their parts as homework, without a mock and
// without AI. Library Reading (Academic, General Training) and Listening, one
// passage, one part; Writing Task 1, a letter, Task 2; Speaking Parts 1, 2, 3.
import { createClient } from "@supabase/supabase-js";
import { show, signIn, step, approve, assign, ok, sql, done, BASE, T, X, field } from "./lib.mjs";
import { listening, reading } from "../../ts/fixtures/library.mjs";
const [am, mentor, mentor2, st, st2, jamy, parent] = await Promise.all(["am", "mentor", "mentor", "student", "student", "owner", "parent"].map((w, i) => signIn(`qa.${w}@linguabc.test`, i === 3 || i === 4 || i === 6)));
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1");
const RUN = String(Date.now()).slice(-5), title = (s) => `B4 ${s} ${RUN}`;
const lit = (o) => `'${JSON.stringify(o).replaceAll("'", "''")}'`;
const spent = sql("select count(*) from ai_requests");
const ALI = sql("select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test' limit 1");
const until = async (what, fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`waited for ${what}`); };
const mine = (hw) => JSON.parse(sql(`select row_to_json(x) from (select id, status, score, answers from submissions where homework_id='${hw}' and student_id='${ALI}') x`) || "null");

// ------------------------------------------------ the Library, made here
function wav(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 4)), 44 + i * 2);
  return b;
}
const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error("local stack only");
async function library(skill, name, status) {
  const f = (skill === "reading" ? reading : listening)(RUN.slice(-2), `${name[0]}${RUN.slice(-3)}`), id = crypto.randomUUID(), transcripts = {};
  const sections = await Promise.all(f.sections.map(async ({ speakers, script, ...s }) => {
    if (skill === "reading") return s;
    void speakers; transcripts[s.id] = script; const path = `tests/${id}/${crypto.randomUUID()}.mp3`;
    const { error } = await service.storage.from("library-audio").upload(path, wav(4), { contentType: "audio/mpeg" }); if (error) throw error;
    return { ...s, audio_path: path };
  }));
  sql(`insert into library_tests (id, skill, title, level, status, sections, question_count, published_at) values ('${id}', '${skill}', '${title(name)}', 'B2', '${status}', ${lit(sections)}, 40, now());
       insert into library_test_keys (test_id, answers, transcripts) values ('${id}', ${lit(f.answers)}, ${lit(transcripts)})`);
  return { id, title: title(name), key: f.answers, questions: sections.flatMap((s) => s.questions) };
}
const [ac, gt, li] = await Promise.all([library("reading", "academic", "published"), library("reading", "general", "draft"), library("listening", "listening", "published")]);

/** Sets what this button offers to the group; returns the homework. */
async function set(p, test, nth) {
  await p.goto(`${BASE}/homework/library/tests/${test.id}`);
  await p.getByRole("button", { name: X(nth == null ? "Set the whole test" : "Set this part") }).nth(nth ?? 0).click();
  const d = p.locator("dialog[open]").last(); await d.locator('[name="group_id"]').selectOption({ label: group });
  await d.getByRole("button", { name: X("Assign") }).click(); const a = d.locator('a[href^="/homework/"]').first(); await a.waitFor();
  return (await a.getAttribute("href")).split("/").pop();
}
/** Answers one question of the screen right. */
async function right(f, q, k) {
  if (q.type === "gap") return f.locator("input").fill(k.accepted[0]);
  const i = q.type === "tfng" ? ["true", "false", "not_given"].indexOf(k.answer) : q.type === "ynng" ? ["yes", "no", "not_given"].indexOf(k.answer) : k.answer;
  await f.locator("label").nth(i).click();
}
const start = async (p, hw) => { await p.goto(`${BASE}/student/homework/${hw}`); await p.getByRole("link", { name: T("Open the test") }).click(); await p.getByRole("button", { name: X("Start the test") }).click(); await p.getByRole("timer").waitFor(); };
/** Answers questions `from` to `to` (numbers) on the test screen. */
async function fill(p, test, sizes, from, to) {
  let n = 0;
  for (const [i, size] of sizes.entries()) {
    const own = test.questions.slice(n, n + size); n += size;
    const todo = own.map((q, k) => [q, k, n - size + k + 1]).filter(([, , no]) => no >= from && no <= to); if (!todo.length) continue;
    await p.getByRole("tab").nth(i).click(); const tab = p.getByRole("button", { name: X("Questions") }); if (await tab.count() && await tab.isVisible()) await tab.click();
    for (const [q, k] of todo) await right(field(p, k), q, test.key[q.id]);
  }
}
const handIn = async (p, hw) => {
  await p.getByRole("button", { name: X("Hand in") }).click(); await p.getByRole("button", { name: X("Go on") }).or(p.getByRole("button", { name: X("Keep writing") })).waitFor();
  await p.getByRole("button", { name: X("Hand in") }).last().click(); await until("handing in", () => /submitted|reviewed/.test(mine(hw)?.status));
};
const READ = [13, 13, 14], LISTEN = [10, 10, 10, 10];

// ================================================================= Reading and Listening
async function objective() {
  await step(jamy, "Jamy: a Reading test is General Training; saved and published", async () => {
    await jamy.goto(`${BASE}/platform/tests/${gt.id}`); await jamy.locator("select").filter({ has: jamy.locator('option[value="ielts_general"]') }).selectOption("ielts_general");
    await jamy.getByRole("button", { name: X("Save draft") }).click(); await until("saving", () => sql(`select course from library_tests where id='${gt.id}'`) === "ielts_general");
    await jamy.getByRole("button", { name: X("Publish") }).click(); await until("publishing", () => sql(`select status from library_tests where id='${gt.id}'`) === "published");
    ok(sql(`select question_count from library_tests where id='${gt.id}'`) === "40", "questions lost");
  });
  let hw, part;
  await step(mentor, "mentor: finds whole tests in the Library and sets one; no mock is made", async () => {
    const mocks = sql("select count(*) from mock_sessions");
    await mentor.goto(`${BASE}/homework/library?kind=test`); await mentor.getByRole("link", { name: ac.title }).waitFor(); await mentor.getByRole("link", { name: new RegExp(`General Training.*${gt.title}`, "s") }).waitFor();
    await mentor.getByRole("link", { name: ac.title }).click(); await mentor.getByRole("button", { name: X("Set this part") }).nth(2).waitFor();
    ok(!(await mentor.content()).includes('"accepted"'), "the key is in the page");
    hw = await set(mentor, ac); ok(sql(`select exam from homework where id='${hw}'`) === "reading", "not a timed test"); ok(sql("select count(*) from mock_sessions") === mocks, "a mock was made");
  });
  await step(st, "student (phone): starts, answers, reloads the page and goes on", async () => {
    await start(st, hw); ok(/^(59|60):/.test((await st.getByRole("timer").innerText()).trim()), "60 minutes");
    await st.getByText(ac.questions[0] ? "QA passage 1" : "").waitFor(); await fill(st, ac, READ, 1, 9);
    await until("saving", () => Object.keys(mine(hw)?.answers ?? {}).length === 9); await st.screenshot({ path: `${process.env.QA_OUT}/reading-phone.png` });
    st.once("dialog", (d) => d.accept()); await st.goto(`${BASE}/exam/homework/${hw}`); await st.getByRole("button", { name: X("Continue the test") }).click(); await st.getByRole("timer").waitFor();
    ok((await st.getByRole("tab").first().innerText()).includes("9/13"), "the answers are gone");
  });
  await step(st, "student: 31 of 40 is Academic band 7.0, with the texts and answers", async () => {
    await fill(st, ac, READ, 10, 31); await handIn(st, hw); await st.goto(`${BASE}/student/homework/${hw}`);
    await st.getByText("31 of 40 right").waitFor(); await st.getByText(/Estimated practice band 7\.0/).waitFor(); await st.getByText(/Not an official IELTS score/).first().waitFor();
    await st.getByText("QA passage 3").first().waitFor(); ok(Number(mine(hw).score) === 77.5, `score ${mine(hw).score}`);
  });
  await step(mentor, "mentor and parent see the same result", async () => {
    await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByText(T("{a} of {b} right")).first().waitFor(); await mentor.getByText(/7\.0/).first().waitFor();
    await mentor.locator(`a[href^="/homework/assignments/"]`).first().click(); await mentor.getByText("QA passage 2").waitFor();
    await parent.goto(`${BASE}/parent/homework`); await parent.getByText(/31.*40|40.*31/).first().waitFor(); await parent.getByText(/7\.0/).first().waitFor();
  });
  await step(st, "General Training: the same 31 of 40 is band 6.0", async () => {
    const g = await set(mentor, gt); await start(st, g); await fill(st, gt, READ, 1, 31); await handIn(st, g); await st.goto(`${BASE}/student/homework/${g}`);
    await st.getByText("31 of 40 right").waitFor(); await st.getByText(/Estimated practice band 6\.0/).waitFor(); await st.getByText(/IELTS General Training/).first().waitFor();
  });
  await step(st, "one passage is ordinary homework: 13 questions, a score, no band", async () => {
    part = await set(mentor, ac, 1); const own = ac.questions.slice(13, 26); await st.goto(`${BASE}/student/homework/${part}`); await st.locator(".library-prose").first().waitFor();
    ok(await st.locator("fieldset").count() === 13, "not 13 questions");
    for (const [i, q] of own.entries()) if (i < 12) await right(field(st, i), q, ac.key[q.id]);
    await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await until("handing in", () => /submitted|reviewed/.test(mine(part)?.status));
    await st.reload(); ok(Math.round(Number(mine(part).score)) === 92, `score ${mine(part).score}`); ok(await st.getByText(/band \d/i).count() === 0, "a band for a passage");
  });
  await step(st, "Listening: every part plays once by itself; opened again it goes on, not back", async () => {
    hw = await set(mentor, li); await start(st, hw); await st.getByText("Playing: Part 1").waitFor(); await st.getByText("Playing: Part 2").waitFor({ timeout: 15000 });
    ok(await st.locator("audio").count() === 0, "a player that can be rewound");
    st.once("dialog", (d) => d.accept()); await st.goto(`${BASE}/exam/homework/${hw}`); await st.getByRole("button", { name: X("Continue the test") }).click(); await st.getByText(/Playing: Part [234]/).waitFor();
    await fill(st, li, LISTEN, 1, 26); await st.getByText("The recording has finished.").waitFor({ timeout: 40000 }); await handIn(st, hw);
    await st.goto(`${BASE}/student/homework/${hw}`); await st.getByText("26 of 40 right").waitFor(); await st.getByText(/Estimated practice band 6\.5/).waitFor();
    ok(!/QA goodbye|You will hear a made-up recording/.test(await st.locator("main").innerText()), "the script before the teacher shows it"); await show(mentor, hw); await st.reload();
    await st.getByText("Listen again").first().click(); await until("the recording", () => st.locator("audio").first().evaluate((a) => a.readyState > 0)); await st.getByText("QA goodbye").or(st.getByText(/You will hear a made-up recording/)).first().waitFor();
  });
  await step(st, "one Listening part: the student hears it on the homework page", async () => {
    part = await set(mentor, li, 1); await st.goto(`${BASE}/student/homework/${part}`); await until("the recording", () => st.locator("audio").first().evaluate((a) => a.readyState > 0 && a.duration > 3));
    ok(!(await st.content()).includes("You will hear a made-up recording"), "the script is shown before");
    for (const [i, q] of li.questions.slice(10, 20).entries()) await right(field(st, i), q, li.key[q.id]);
    await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await until("marking", () => Number(mine(part)?.score) === 100);
  });
}

// ================================================================= Writing and Speaking
const label = (p, en) => p.getByRole("textbox", { name: T(en) }).first();
async function make(kind, name, parts, texts, general) {
  await mentor2.goto(`${BASE}/homework/new/exam?kind=${kind}`); await label(mentor2, "Title").fill(title(name));
  if (general) await mentor2.locator("select").filter({ has: mentor2.locator('option[value="general"]') }).selectOption("general");
  const boxes = mentor2.locator('fieldset input[type="checkbox"]'); for (let i = 0; i < await boxes.count(); i++) if (!parts.includes(i + 1)) await boxes.nth(i).uncheck();
  for (const [l, v] of Object.entries(texts)) await label(mentor2, l).fill(v);
  await mentor2.getByRole("button", { name: X("Save test") }).click(); await mentor2.waitForURL(/homework\/assignments\/[0-9a-f-]{36}/); const id = mentor2.url().match(/[0-9a-f-]{36}/)[0];
  await approve(am, id); return assign(mentor2, id, group);
}
/** The mentor marks by the criteria; `bands` per part of the form. */
async function mark(hw, bands, note, overall) {
  await mentor2.goto(`${BASE}/homework/${hw}`); await mentor2.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click();
  const d = mentor2.locator("dialog[open]").last(), s = d.locator("details select"); await s.first().waitFor(); ok(await s.count() === bands.length, `${await s.count()} criteria`);
  for (const [i, b] of bands.entries()) await s.nth(i).selectOption(String(b));
  await d.locator("details textarea").first().fill(note); await d.getByRole("button", { name: X("Use these marks") }).click();
  if (overall == null) ok(await d.locator('input[name="band"]').count() === 0, "a band can be given for a part of Speaking"); else ok(Number(await d.locator('input[name="band"]').inputValue()) === overall, `band ${await d.locator('input[name="band"]').inputValue()}`);
  await mentor2.screenshot({ path: `${process.env.QA_OUT}/marks-${hw.slice(0, 4)}.png`, fullPage: true });
  await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached", timeout: 15000 });
}
async function writes(hw, minutes, words) {
  await start(st2, hw); ok(new RegExp(`^(${minutes - 1}|${minutes}):`).test((await st2.getByRole("timer").innerText()).trim()), `not ${minutes} minutes`); ok(await st2.getByRole("tab").count() === 0, "two tasks");
  await st2.getByText(new RegExp(`at least ${words}`)).last().waitFor(); await st2.locator("textarea").fill("Tourism brings money and work to a city. ".repeat(20)); await handIn(st2, hw);
}
async function speaks(hw, cards) {
  await st2.goto(`${BASE}/student/homework/${hw}`); await st2.getByText(/Speaking practice/).waitFor(); await st2.goto(`${BASE}/exam/homework/${hw}`);
  await st2.getByRole("button", { name: T("Check my microphone") }).click(); await st2.getByRole("button", { name: T("Start the test") }).click();
  const finish = st2.getByRole("button", { name: T("Finish answer") }), ready = st2.getByRole("button", { name: T("I am ready") });
  for (let n = 0; n < cards; n++) { await finish.or(ready).first().waitFor({ timeout: 40000 }); if (await ready.count()) { await ready.click(); await finish.waitFor(); } await st2.waitForTimeout(2200); await finish.click(); await finish.waitFor({ state: "detached", timeout: 20000 }); }
  await until("handing in", () => mine(hw)?.status === "submitted");
}
async function subjective() {
  let hw;
  for (const [name, part, texts, general, minutes, words, bands, band] of [
    ["Academic Task 1", 1, { "Task 1": "The table shows visitors to two cities. Write at least 150 words." }, false, 20, 150, [6, 6, 6, 5], 5.5],
    ["letter", 1, { "Task 1": "Write a letter to your landlord. Say what is broken." }, true, 20, 150, [7, 7, 6, 6], 6.5],
    ["Task 2", 2, { "Task 2": "Is tourism good for a city? Write at least 250 words." }, false, 40, 250, [7, 6, 7, 7], 6.5]]) {
    await step(st2, `Writing, only the ${name}: set, written, marked by its criteria, seen`, async () => {
      hw = await make("writing", name, [part], texts, general);
      ok(sql(`select a.content->'questions'->0->>'task' || ' ' || a.course from homework h join assignments a on a.id=h.assignment_id where h.id='${hw}'`) === `${part === 2 ? "writing_t2" : general ? "writing_general_t1" : "writing_academic_t1"} ${general ? "ielts_general" : "ielts_academic"}`, "stored task");
      await writes(hw, minutes, words); await mark(hw, bands, `About the ${name}`, band);
      await st2.goto(`${BASE}/student/homework/${hw}`); await st2.getByText(`About the ${name}`).waitFor(); await st2.getByText(new RegExp(`band ${band.toFixed(1)}`, "i")).first().waitFor();
      await st2.getByText(new RegExp(part === 2 ? "Task Response" : "Task Achievement")).first().waitFor(); await st2.getByText(/set by your teacher|not an official/i).first().waitFor();
    });
  }
  for (const [name, part, texts, cards] of [["Part 1", 1, { "Part 1: questions about the student": "Do you like music?" }, 1], ["Part 2", 2, { "Part 2: the card": "Describe a trip.\nYou should say where you went." }, 1], ["Part 3", 3, { "Part 3: discussion questions": "Why do people travel?" }, 1]]) {
    await step(st2, `Speaking, only ${name}: criteria and feedback, never a Speaking band`, async () => {
      hw = await make("speaking", name, [part], texts); await speaks(hw, cards); await mark(hw, [6, 6, 7, 7], `About ${name}`, null);
      await st2.goto(`${BASE}/student/homework/${hw}`); await st2.getByText(`About ${name}`).waitFor(); await st2.getByText(/Pronunciation/).first().waitFor(); await st2.getByText(/no Speaking band/).first().waitFor();
      ok(await st2.getByText(/estimated (IELTS )?band \d/i).count() === 0, "a Speaking band is shown"); ok(sql(`select count(*) from submission_assessments x join submissions s on s.id=x.submission_id where s.homework_id='${hw}' and x.band is not null`) === "0", "a band is stored");
    });
  }
  await step(mentor2, "the mentor opens the marks again: they are there, and a change reaches the student", async () => {
    await mentor2.goto(`${BASE}/homework/${hw}`); await mentor2.getByRole("button", { name: /edit|review|tekshir|baho|tahrir|провер|оцен|измен/i }).first().click(); const d = mentor2.locator("dialog[open]").last(), s = d.locator("details select");
    ok((await s.evaluateAll((x) => x.map((o) => o.value).join())) === "6,6,7,7", "the earlier marks are gone"); ok(await d.locator("details textarea").first().inputValue() === "About Part 3", "the feedback is gone");
    await s.first().selectOption("8"); await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached", timeout: 15000 });
    await st2.goto(`${BASE}/student/homework/${hw}`); await st2.getByText(/8\.0/).first().waitFor();
  });
}
await Promise.all([objective(), subjective()]);
await step(null, "no AI was asked for any of it", async () => ok(sql("select count(*) from ai_requests") === spent, "AI requests were made"));
await done();
