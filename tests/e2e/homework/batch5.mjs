// Batch 5: General English at every level, A1 to C2, from the mentor's editor to
// the student's result and progress, first without any AI; then the AI's part
// (fake-ai.mjs): a draft for the level, marks for the level, a mentor's approval.
import { centreDay } from "../dates.mjs";
import { signIn, step, write, approve, assign, answer, ok, sql, done, BASE, T, X, field } from "./lib.mjs";
const [am, mentor, st, parent] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test", true), signIn("qa.parent@linguabc.test", true)]);
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1");
const center = sql("select m.center_id from memberships m join auth.users u on u.id=m.user_id where u.email='qa.mentor@linguabc.test' limit 1");
const RUN = String(Date.now()).slice(-5), title = (s) => `B5 ${s} ${RUN}`;
// Progress counts homework set while the student was in the group. Make that so by a date of
// its own (the student joined with the group), not by the hour at which this runs.
sql(`update enrollments set start_date = '${centreDay(-7)}' where start_date > '${centreDay(-7)}' and student_id = (select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test' limit 1)`);
const spent = sql("select count(*) from ai_requests");
const until = async (what, fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return; await new Promise((r) => setTimeout(r, 300)); } throw new Error(`waited for ${what}`); };
const ALI = sql("select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test' limit 1");
const mine = (hw) => JSON.parse(sql(`select row_to_json(x) from (select id, status, score from submissions where homework_id='${hw}' and student_id='${ALI}') x`) || "null");
const mc = { type: "mc", prompt: "Choose the right word.", options: ["go", "goes", "going"], answer: 1 };
const sentence = { type: "sentence", starter: "Sentence correction", prompt: "She don't like tea.", accepted: ["She doesn't like tea.", "She dislikes tea."] };
const say = (topic) => ({ type: "speak", starter: "Talk about a topic", prompt: topic });

// Every level: another skill and other question types, each with writing or speaking to mark by hand.
// `right` is worth full marks except the ones named in `lost`.
const LEVELS = [
  { level: "A1", skill: "vocabulary", passage: "This is Anna. She has a cat.", length: "Write 20 to 40 words.", qs: [mc, { type: "gap", starter: "Grammar gap", prompt: "Anna ____ (have) a cat.", accepted: ["has"], words: 1 }, sentence, { type: "open", starter: "Paragraph", prompt: "My family" }],
    a: [1, "has", "she does not like tea", "My family is big. I have two brothers. They are funny."], score: (3 + 7) / 13 },
  { level: "A2", skill: "mixed", passage: "Tom went to the market on Sunday.", qs: [mc, { type: "gap", prompt: "Listen. The shop opens at ____.", accepted: ["nine", "9"], words: 1 }, { type: "sentence", starter: "Translation into English", prompt: "Men kecha bozorga bordim.", accepted: ["I went to the market yesterday.", "Yesterday I went to the market."] }, { type: "open", starter: "Email", prompt: "a friend, about your weekend" }, say("Your last holiday")],
    a: [1, "9", "yesterday I went to the market", "Hi Tom, I went to the river and I swam with my brother.", "REC"], score: (3 + 7 + 7) / 23, script: "Anna: The shop opens at nine." },
  { level: "B1", skill: "reading", passage: "The library is free for students.", qs: [{ type: "tfng", prompt: "Students pay for the library.", answer: "FALSE" }, { type: "multi", prompt: "Choose two.", options: ["books", "maps", "cars", "boats"], answer: [0, 1] }, { type: "matching", prompt: "Paragraph A", pool: ["Opening hours", "Prices", "Rules"], answer: 1 }, { type: "open", starter: "Paragraph", prompt: "Why libraries matter" }],
    a: [1, [0, 1], 1, "Libraries matter because people can read there and because they are quiet places for study."], score: (4 + 7) / 14 },
  { level: "B2", skill: "writing", qs: [{ ...mc, prompt: "Which linker shows contrast?", options: ["and", "however", "so"] }, { type: "open", starter: "Free writing", prompt: "A review of a film" }], a: [1, "The film was exciting; however, its ending was rather weak and the music did not help."], score: (1 + 7) / 11 },
  { level: "C1", skill: "grammar", qs: [mc, { type: "sentence", starter: "Sentence transformation", prompt: "I had never seen such a mess. (NEVER)", accepted: ["Never had I seen such a mess."] }, { type: "gap", starter: "Word formation", prompt: "The plan was wholly ____. (REALIST)", accepted: ["unrealistic"], words: 1 }, { type: "open", starter: "Free writing", prompt: "Should cities ban cars?" }],
    a: [1, "I had never seen such a mess.", "unrealistic", "Seldom has a policy divided opinion so sharply, and yet the evidence is not in doubt."], score: (2 + 7) / 13, wrong: "Never had I seen such a mess." },
  { level: "C2", skill: "speaking", length: null, qs: [mc, say("Is irony a kind of honesty?")], a: [1, "REC"], score: (1 + 7) / 11 },
];
/** Four criteria for each part; 4, 3, 3.5 and 3.5 make 70%. */
async function mark(hw, l) {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click();
  const d = mentor.locator("dialog[open]").last(), s = d.locator("details select"); await s.first().waitFor();
  const parts = l.qs.filter((q) => q.type === "open").length + (l.qs.some((q) => q.type === "speak") ? 1 : 0);
  ok(await s.count() === parts * 4, `${await s.count()} criteria`); ok(await s.first().locator("option").count() === 12, "not 0 to 5"); ok(await d.locator('input[name="band"]').count() === 0, "a band is asked for");
  await d.getByText(new RegExp(`5[^.]*${l.level}|${l.level}[^.]*5`)).first().waitFor();
  for (let i = 0; i < parts * 4; i++) await s.nth(i).selectOption(["4", "3", "3.5", "3.5"][i % 4]);
  for (let i = 0; i < parts; i++) await d.locator("details textarea").nth(i).fill(`Feedback ${i + 1} for ${l.level}`);
  await d.getByRole("button", { name: X("Use these marks") }).click();
  await mentor.screenshot({ path: `${process.env.QA_OUT}/marks-${l.level}.png`, fullPage: true });
  await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached", timeout: 15000 });
}
function wav(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 4)), 44 + i * 2);
  return b;
}
/** Mixed homework: its own script and the teacher's recording. */
const listening = (l) => async (p) => {
  if (!l.script) return;
  const part = p.locator("details").filter({ hasText: T("Listening part (optional)") }).first(); await part.locator("summary").first().click(); await part.locator("textarea").fill(l.script);
  const up = part.locator("label").filter({ hasText: T("Upload a recording") }).first(); await p.locator(`[id="${await up.getAttribute("for")}"]`).setInputFiles({ name: "shop.wav", mimeType: "audio/wav", buffer: wav(4) }); await part.locator("audio").waitFor();
};

const made = {};
for (const l of LEVELS) {
  await step(mentor, `${l.level} ${l.skill}: the mentor writes it, it is approved and set`, async () => {
    const id = await write(mentor, { title: title(l.level), skill: l.skill, level: l.level, passage: l.passage, qs: l.qs.map((q) => ({ ...q })), before: listening(l) });
    const row = JSON.parse(sql(`select row_to_json(x) from (select level, course, mixed, skill, content from assignments where id='${id}') x`));
    ok(row.level === l.level && row.course === "general" && row.mixed === (l.skill === "mixed") && row.skill === (l.skill === "mixed" ? "reading" : l.skill), `stored ${row.level} ${row.course} ${row.skill} ${row.mixed}`);
    const range = { A1: "20 to 40", A2: "40 to 70", B1: "80 to 120", B2: "140 to 190", C1: "200 to 250" }[l.level], open = row.content.questions.find((q) => q.type === "open"); if (open) ok(open.prompt.includes(`Write ${range} words.`), `prompt ${open.prompt}`);
    await approve(am, id); made[l.level] = await assign(mentor, id, group);
  });
  await step(st, `${l.level}: the student does it on a phone`, async () => {
    const hw = made[l.level]; await st.goto(`${BASE}/student/homework/${hw}`); await field(st, 0).waitFor(); const page = await st.content(); ok(!/doesn't like tea|Never had I seen|"accepted"/.test(page), "an answer is in the page");
    if (l.script) { ok(!page.includes("opens at nine"), "the script is shown before"); await st.getByText("Tom went to the market").waitFor(); await until("the recording", () => st.locator("audio").first().evaluate((a) => a.readyState > 0)); }
    await st.screenshot({ path: `${process.env.QA_OUT}/student-${l.level}.png`, fullPage: true });
    await answer(st, hw, l.a); ok(mine(hw).status === "submitted", mine(hw).status);
  });
  await step(mentor, `${l.level}: marked by the criteria of the level, no AI, no band`, async () => {
    await mark(made[l.level], l); const got = Number(mine(made[l.level]).score), want = Math.round(l.score * 10000) / 100; ok(Math.abs(got - want) < 0.02, `score ${got}, not ${want}`);
  });
  await step(st, `${l.level}: the student sees criteria out of 5, feedback and answers; never a band`, async () => {
    await st.goto(`${BASE}/student/homework/${made[l.level]}`); await st.getByText(`Feedback 1 for ${l.level}`).waitFor(); await st.getByText(`Marks are out of 5 for level ${l.level}`, { exact: false }).first().waitFor(); await st.getByText("4/5").first().waitFor();
    const text = await st.locator("main").innerText(); ok(!/\bband\b/i.test(text), "a band is shown"); if (l.wrong) ok(text.includes(l.wrong), "the right sentence is missing"); if (l.script) ok(text.includes("opens at nine"), "no script after handing in");
    await st.screenshot({ path: `${process.env.QA_OUT}/result-${l.level}.png`, fullPage: true });
  });
}
await step(parent, "the parent and the student's progress have all six, mixed as its own skill", async () => {
  await parent.goto(`${BASE}/parent/homework`); for (const l of LEVELS) await parent.getByText(title(l.level)).first().waitFor();
  await st.goto(`${BASE}/student/progress`); await st.getByText(/Mixed/i).first().waitFor();
});
await step(mentor, "mixed homework opens again as it was, its copy keeps text, script and recording", async () => {
  const id = sql(`select assignment_id from homework where id='${made.A2}'`); await mentor.goto(`${BASE}/homework/assignments/${id}`); await mentor.getByText("Tom went to the market").first().waitFor(); await mentor.getByText(T("Mixed")).first().waitFor();
  await mentor.locator('a[href*="copy"]').first().click(); await mentor.locator('input[maxlength="200"]').first().waitFor(); await mentor.locator('input[maxlength="200"]').first().fill(title("copy"));
  ok(await mentor.locator('textarea').first().inputValue() === "Tom went to the market on Sunday.", "the text"); ok((await mentor.locator("details textarea").first().inputValue()) === "Anna: The shop opens at nine.", "the script");
  await mentor.getByRole("button", { name: X("Save assignment") }).click(); await until("saving", () => sql(`select count(*) from assignments where title='${title("copy")}' and mixed and content->>'audio_path' is not null`) === "1");
});
await step(mentor, "level, course and skill are independent: an IELTS course at A2 and at C2", async () => {
  for (const [level, course] of [["A2", "ielts_general"], ["C2", "ielts_academic"]]) {
    const id = await write(mentor, { title: title(`${course} ${level}`), skill: "grammar", level, course, qs: [mc, { ...sentence }] }); ok(sql(`select level || ' ' || course || ' ' || skill from assignments where id='${id}'`) === `${level} ${course} grammar`, "stored otherwise");
  }
});
await step(null, "no AI was asked for any of it", async () => ok(sql("select count(*) from ai_requests") === spent, "AI requests were made"));

// ================================================================= with an AI plan: the draft and the marks follow the level
const before = sql(`select assessment_enabled from centers where id='${center}'`), limits = sql(`select coalesce((select to_jsonb(l) from center_ai_limits l where center_id='${center}')::text, '')`);
const AI = process.env.OPENROUTER_BASE_URL.replace(/\/api\/v1\/?$/, ""), ask = async (path) => (await fetch(`${AI}${path}`)).json();
sql(`insert into center_ai_limits (center_id, monthly_budget_usd, assessments_per_day, assessments_per_month, features) values ('${center}', 5, 100, 1000, '{assessment,generate,extract,audio}')
     on conflict (center_id) do update set monthly_budget_usd=5, assessments_per_day=100, assessments_per_month=1000, features=excluded.features, valid_until=null; update centers set assessment_enabled=true where id='${center}'`);
sql("update assessment_engines set is_current=true where version='assess-2026-12.3'");
const drafts = {};
for (const level of ["A1", "A2", "B1", "B2", "C1", "C2"]) await step(mentor, `AI draft for ${level}: the request carries this level's rules, once`, async () => {
  const n = (await ask("/calls")).calls;
  await mentor.goto(`${BASE}/homework/new/ai`); await mentor.locator('select[name="skill"]').selectOption("mixed"); await mentor.locator('select[name="level"]').selectOption(level); await mentor.locator('input[name="topic"]').fill(`Rivers ${RUN}`); await mentor.locator('input[name="count"]').fill("4");
  await mentor.getByRole("button", { name: X("Generate draft") }).click(); await mentor.getByText(`A made-up text for level ${level}.`).waitFor();
  ok((await ask("/calls")).calls === n + 1, "not one request"); const { user } = await ask("/last"); ok(user.includes(`CEFR level ${level}.`) && user.includes("Course: General English") && user.includes("mixed skills"), user.slice(0, 200)); drafts[level] = user.slice(0, 900);
  if (level === "A1") { await mentor.locator('input[maxlength="200"]').first().fill(title("AI A1")); await mentor.getByRole("button", { name: X("Save assignment") }).click(); await mentor.waitForURL(/homework\/assignments\/[0-9a-f-]{36}/); }
  if (level === "C2") {   // asked again: the same draft comes back and costs nothing
    await mentor.goto(`${BASE}/homework/new/ai`); await mentor.locator('select[name="skill"]').selectOption("mixed"); await mentor.locator('select[name="level"]').selectOption(level); await mentor.locator('input[name="topic"]').fill(`Rivers ${RUN}`); await mentor.locator('input[name="count"]').fill("4");
    await mentor.getByRole("button", { name: X("Generate draft") }).click(); await mentor.getByText(`A made-up text for level ${level}.`).waitFor(); ok((await ask("/calls")).calls === n + 1, "paid for twice"); ok(new Set(Object.values(drafts)).size === 6, "two levels got the same request");
  }
});
let hw, secret;
await step(st, "AI marks for A1: set, handed in; the student sees nothing before the mentor approves", async () => {
  const id = sql(`select id from assignments where title='${title("AI A1")}'`); ok(sql(`select level || ' ' || mixed || ' ' || source from assignments where id='${id}'`) === "A1 true ai", "stored otherwise");
  await approve(am, id); hw = await assign(mentor, id, group); await answer(st, hw, [0, "She does not know", "I get up at seven. I go to school. I like it.", null]);   // (with a recording there would be no AI: it is switched off for speech, app.speaking_ai_on)
  ok(sql(`select engine_version from assessment_jobs j where submission_id='${mine(hw).id}'`) === "assess-2026-12.3", "not the level release");
  await until("the AI's marks", () => sql(`select count(*) from submission_assessments where submission_id='${mine(hw).id}'`) === "1", 100000);
  ok(sql(`select (items#>>'{q3,scale}') || ' ' || (items#>>'{q3,level}') || ' ' || coalesce(band::text, 'none') from submission_assessments where submission_id='${mine(hw).id}'`) === "level A1 none", "not marks for A1");
  await st.goto(`${BASE}/student/homework/${hw}`); secret = sql(`select items#>>'{q3,feedback}' from submission_assessments where submission_id='${mine(hw).id}'`); ok(/^Fake level feedback no\. /.test(secret), "no feedback");   // (earlier approved feedback is in the bell)
  for (const path of [`/student/homework/${hw}`, "/student/homework", "/student/progress"]) { await st.goto(`${BASE}${path}`); ok(!(await st.content()).includes(secret), `shown before approval on ${path}`); } ok(mine(hw).status === "submitted", "released by itself");
});
await step(mentor, "the mentor reads and approves them; the student then sees them, once paid", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: /review|tekshir|baho|провер|оцен/i }).first().click(); const d = mentor.locator("dialog[open]").last(); await d.getByText(/Fake level feedback/).filter({ visible: true }).first().waitFor(); await d.getByText("4/5").first().waitFor();
  await mentor.screenshot({ path: `${process.env.QA_OUT}/ai-review.png`, fullPage: true });
  await d.locator('button[type="submit"]').last().click(); await d.waitFor({ state: "detached", timeout: 15000 }); await until("the release", () => mine(hw).status === "reviewed");
  await st.goto(`${BASE}/student/homework/${hw}`); await st.getByText(secret).first().waitFor(); if (!(await st.getByText("4/5").first().isVisible())) await st.locator("details").filter({ hasText: "4/5" }).locator("summary").first().click(); await st.getByText("4/5").first().waitFor(); ok(!/\bband\b/i.test(await st.locator("main").innerText()), "a band is shown");
  ok(sql(`select count(*) from assessment_jobs where submission_id='${mine(hw).id}'`) === "1", "marked twice");
});
// back to how the other walks expect the centre
sql("update assessment_engines set is_current=false where scale='level'"); sql(`update centers set assessment_enabled=${before === "t"} where id='${center}'; delete from center_ai_limits where center_id='${center}'`);
if (limits) sql(`insert into center_ai_limits select * from jsonb_populate_record(null::center_ai_limits, '${limits.replaceAll("'", "''")}'::jsonb)`);
await done();
