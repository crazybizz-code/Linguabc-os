// Batch 3: pictures, charts, files, the teacher's own recording, playing and
// recording on a phone, saving by itself; all of it in a centre without AI.
import { signIn, step, write, assign, approve, sub, ok, sql, done, BASE, T, X, field, browser } from "./lib.mjs";
const [am, mentor, st] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test", true)]);
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1");
const center = sql("select center_id from memberships m join auth.users u on u.id=m.user_id where u.email='qa.mentor@linguabc.test' limit 1");
const until = async (q, want, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (sql(q) === want) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`${q}: ${sql(q)}, not ${want}`); };
const title = (s) => `B3 ${s} ${Date.now() % 100000}`;

// ------------------------------------------------ files, made here
function wav(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 4)), 44 + i * 2);
  return b;
}
const drawn = async (w, h, words, type) => Buffer.from((await mentor.evaluate(([w, h, words, type]) => {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
  g.fillStyle = "#e7efe4"; g.fillRect(0, 0, w, h); g.fillStyle = "#12392b"; g.font = `${Math.round(h / 8)}px sans-serif`; g.fillText(words, w / 12, h / 2); g.strokeRect(w / 20, h / 20, w * 0.9, h * 0.9);
  return c.toDataURL(type, 0.9);
}, [w, h, words, type])).split(",")[1], "base64");
const map = await drawn(900, 600, "A  bridge   B", "image/png"), photo0 = await drawn(3200, 1800, "Library", "image/jpeg");
const exif = Buffer.from("Exif\0\0GPSLatitude-41.31"), seg = Buffer.concat([Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif]);
const photo = Buffer.concat([photo0.subarray(0, 2), seg, photo0.subarray(2)]);   // as a phone writes it: with the place inside
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const docx = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(200)]);
const F = (name, mimeType, buffer) => ({ name, mimeType, buffer });
/** Gives a file to the button with this label, inside `where`. */
const give = async (where, label, file) => { const l = where.locator("label").filter({ hasText: T(label) }).first(); await where.locator(`[id="${await l.getAttribute("for")}"]`).setInputFiles(file); };
const card = (p, i) => p.locator("div.rounded-\\[18px\\].p-5").filter({ has: p.locator('option[value="tfng"]') }).nth(i);
const shown = async (img) => { await img.waitFor(); for (let i = 0; i < 40; i++) { if (await img.evaluate((x) => x.complete && x.naturalWidth > 0)) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error("the picture is not shown"); };

// a centre without AI
const keep = sql(`select coalesce(row_to_json(l)::text,'') from center_ai_limits l where center_id='${center}'`);
sql(`update center_ai_limits set valid_until = now() - interval '1 day' where center_id='${center}'`);
ok(sql(`select app.ai_blocked('${center}','audio') is not null and app.ai_blocked('${center}','generate') is not null`) === "t", "the centre still has AI");
const spent = sql("select count(*) from ai_requests");

let reading, hw;
await step(mentor, "a mentor adds pictures, a pie chart, steps, a PDF and a Word file", async () => {
  reading = await write(mentor, {
    title: title("materials"), skill: "reading", level: "B1", passage: "Read about our town.",
    qs: [{ type: "mc", prompt: "What is in the photo?", options: ["A library", "A shop"], answer: 0 },
      { type: "gap", prompt: "The biggest share is ____.", accepted: ["gas"], words: 1 },
      { type: "matching", prompt: "The bridge", pool: ["A", "B", "C"], answer: 1 },
      { type: "open", prompt: "Describe how tea is made." }],
    before: async (p) => {
      await give(p.locator("main"), "Add a file", F("Worksheet.pdf", "application/pdf", pdf)); await p.getByText("Worksheet.pdf").waitFor();
      await give(p.locator("main"), "Add a file", F("Notes.docx", "", docx)); await p.getByText("Notes.docx").waitFor();
      await give(card(p, 0), "Add a picture", F("IMG_1.jpeg", "image/jpeg", photo)); await shown(card(p, 0).locator("img"));
      await card(p, 0).locator('textarea[maxlength="1500"]').fill("A large old building");
      const chart = async (i, kind, table) => { const c = card(p, i); await c.getByRole("button", { name: T("Add a table or chart") }).first().click(); await c.locator("select").filter({ has: p.locator('option[value="pie"]') }).selectOption(kind); await c.locator('textarea[maxlength="6000"]').fill(table); };
      await chart(1, "pie", "Fuel | 2015 | 2025\nGas | 70 | 55\nCoal | 20 | 15\nSun | 10 | 30");
      ok(await card(p, 1).locator("svg[role=img]").count() === 2, "no preview of the pies");
      await chart(3, "process", "Step | What happens\n1 | The leaves are picked by hand early in the morning and carried down to the factory\n2 | They are dried");
      const pool = card(p, 2).locator("div.bg-\\[\\#F5ECE8\\]\\/70"); await give(pool, "Add a picture", F("map.png", "image/png", map)); await shown(pool.locator("img"));
    },
  });
  const stored = JSON.parse(sql(`select json_agg(json_build_object('n', o.name, 'm', o.metadata->>'mimetype') order by o.name) from assignment_files f join storage.objects o on o.name=f.path and o.bucket_id='homework-files' where f.assignment_id='${reading}'`));
  ok(stored.length === 4 && stored.filter((x) => /image/.test(x.m)).length === 2, JSON.stringify(stored));
  ok(sql(`select content->'questions'->0->'image'->>'w' from assignments where id='${reading}'`) === "2000", "the photo was not made smaller");
});
await step(mentor, "the photo no longer says where it was taken; wrong files are refused", async () => {
  const path = sql(`select content->'questions'->0->'image'->>'path' from assignments where id='${reading}'`);
  await mentor.goto(`${BASE}/homework/assignments/${reading}`); await shown(mentor.locator("main img").first());
  const src = await mentor.locator(`main img[src*="${path.split("/")[1]}"]`).getAttribute("src");
  const body = Buffer.from(await (await mentor.request.get(src)).body()); ok(body.length > 5000 && !body.includes("GPSLatitude"), "the place is still in the photo");
  ok(!(await mentor.request.get(src.replace("/sign/", "/public/").replace(/\?.*/, ""))).ok(), "the file is public");
  await mentor.goto(`${BASE}/homework/new/write`);
  await give(mentor.locator("main"), "Add a file", F("fake.pdf", "application/pdf", Buffer.from("<html>"))); await mentor.getByText(T("This file is damaged or has the wrong extension. Save it again and retry.")).waitFor();
  await give(mentor.locator("main"), "Add a file", F("x.svg", "image/svg+xml", Buffer.from("<svg/>"))); await mentor.getByText(T("Use a picture (PNG, JPG, WEBP), a PDF or a Word file (DOCX).")).waitFor();
});
await step(st, "the student sees and opens everything on a phone", async () => {
  await approve(am, reading); hw = await assign(mentor, reading, group);
  await st.goto(`${BASE}/student/homework/${hw}`);
  await shown(field(st, 0).locator("img")); ok(await field(st, 0).locator("img").getAttribute("alt") === "A large old building", "no description");
  ok(await field(st, 1).locator("svg[role=img]").count() === 2, "no pies"); ok(/leaves are picked/.test(await field(st, 3).innerText()), "no steps");
  await shown(st.locator('main img[alt="Picture"]').first());
  for (const [name, type] of [["Worksheet.pdf", /pdf/], ["Notes.docx", /wordprocessing/]]) {
    const a = st.locator("a").filter({ hasText: name }); let href = null; for (let i = 0; i < 20 && !href; i++) { href = await a.getAttribute("href"); await st.waitForTimeout(200); }
    const r = await st.request.get(href); ok(r.ok() && type.test(r.headers()["content-type"]), `${name}: ${r.status()} ${r.headers()["content-type"]}`);
  }
  ok(await st.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the phone");
});
await step(st, "writing is saved by itself and is there after the page is opened again", async () => {
  await field(st, 0).locator("label").nth(0).click(); await field(st, 3).locator("textarea").fill("First the leaves are picked, then dried.");
  await until(`select answers->>'q4' from submissions where homework_id='${hw}' and status='in_progress' limit 1`, "First the leaves are picked, then dried.");
  // the connection is gone for a while: nothing is lost
  const offline = (r) => (r.request().method() === "POST" ? r.abort() : r.continue());
  await st.route("**/student/homework/**", offline);
  await field(st, 3).locator("textarea").fill("First the leaves are picked, then dried, then packed."); await st.getByText(T("Not saved yet. Trying again…")).waitFor({ timeout: 10000 });
  await st.unroute("**/student/homework/**", offline);
  await until(`select answers->>'q4' from submissions where homework_id='${hw}' limit 1`, "First the leaves are picked, then dried, then packed.");
  await st.reload(); ok(/then packed/.test(await field(st, 3).locator("textarea").inputValue()), "the text is gone");
  await field(st, 1).locator("input").fill("gas"); await field(st, 2).locator("label").nth(1).click();
  await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click(); await st.locator("fieldset").first().waitFor({ state: "detached", timeout: 15000 });
  const s = sub(hw); ok(s.status === "submitted" && s.answers.q2 === "gas" && s.answers.q3 === 1, JSON.stringify(s));
  await shown(st.locator('main img[alt="A large old building"]'));
});
await step(mentor, "the mentor reviews it with the pictures beside the answers", async () => {
  await mentor.goto(`${BASE}/homework/${hw}`); await mentor.getByRole("button", { name: X("Review") }).first().click(); const d = mentor.locator("dialog[open]").last();
  await shown(d.locator("img").first()); ok(/then packed/.test(await d.innerText()), "no answer");
  await d.locator('input[name="score"]').fill("90"); await d.getByRole("button", { name: X("Save review") }).click(); await until(`select status from submissions where homework_id='${hw}' limit 1`, "reviewed");
});
let heard;
await step(mentor, "listening with the teacher's own recording, without AI", async () => {
  const id = await write(mentor, { title: title("own audio"), skill: "listening", level: "A2", qs: [{ type: "gap", prompt: "The train leaves at ____.", accepted: ["nine"], words: 1 }],
    before: async (p) => {
      ok(!(await p.getByRole("button", { name: T("Generate audio") }).count()), "AI voices are offered without a plan");
      await give(p.locator("main"), "Upload a recording", F("voice.ogg", "audio/ogg", Buffer.from("OggS"))); await p.getByText(T("Use an MP3, M4A or WAV recording.")).waitFor();
      await give(p.locator("main"), "Upload a recording", F("lesson.wav", "audio/wav", wav(20))); await p.locator("audio").waitFor();
    } });
  await approve(am, id); heard = await assign(mentor, id, group); ok(/\.wav$/.test(sql(`select content->>'audio_path' from assignments where id='${id}'`)), "no recording");
});
await step(st, "the recording plays on a phone and goes on after a lost connection", async () => {
  await st.goto(`${BASE}/student/homework/${heard}`); const a = st.locator("audio").first(); await a.waitFor();
  const at = () => a.evaluate((x) => x.currentTime);
  await a.evaluate((x) => x.play()); await st.waitForFunction(() => document.querySelector("audio").currentTime > 1);
  const before = await at(), old = await a.getAttribute("src");
  await a.evaluate((x) => { x.src = x.src.replace("token=", "token=broken"); x.load(); });   // a link that ran out
  await st.waitForFunction(([t, o]) => { const x = document.querySelector("audio"); return x.src !== o && !/broken/.test(x.src) && x.currentTime > t && !x.paused; }, [before, old], { timeout: 12000 });
  await field(st, 0).locator("input").fill("Nine"); await st.getByRole("button", { name: X("Submit") }).click(); await st.getByRole("button", { name: X("Confirm submit") }).click();
  await until(`select score::int from submissions where homework_id='${heard}' and status='submitted'`, "100");
});
let spoken;
await step(st, "a recording that could not be sent is kept and sent again", async () => {
  const id = await write(mentor, { title: title("speaking"), skill: "speaking", level: "B1", qs: [{ type: "speak", prompt: "Describe the picture.", secs: 30 }], before: async (p) => { await give(card(p, 0), "Add a picture", F("map.png", "image/png", map)); await shown(card(p, 0).locator("img")); } });
  await approve(am, id); spoken = await assign(mentor, id, group); await st.goto(`${BASE}/student/homework/${spoken}`); await shown(field(st, 0).locator("img"));
  const down = (r) => (r.request().method() === "POST" ? r.abort() : r.continue()); await st.route("**/storage/v1/object/speaking-answers/**", down);
  const f = field(st, 0); await f.getByRole("button", { name: T("Record your answer") }).click(); await st.waitForTimeout(2200); await f.getByRole("button", { name: X("Stop") }).click();
  const again = f.getByRole("button", { name: T("Send the recording again") }); await again.waitFor({ timeout: 15000 }); await st.unroute("**/storage/v1/object/speaking-answers/**", down);
  await again.click(); await f.locator("audio").waitFor({ timeout: 10000 }); await until(`select (answers ? 'q1')::text from submissions where homework_id='${spoken}' limit 1`, "true");
});
await step(st, "a browser that cannot record takes a recording made on the phone", async () => {
  const ctx = await browser.newContext({ storageState: await st.context().storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { delete window.MediaRecorder; }); const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  await p.goto(`${BASE}/student/homework/${spoken}`); const f = p.locator("fieldset").first(); await f.getByRole("button", { name: T("Record again") }).click();
  await give(f, "Add a recording from your phone", F("long.wav", "audio/wav", wav(60))); await f.getByText(T("This recording is longer than the time for this question. Record a shorter answer.")).waitFor();
  await give(f, "Add a recording from your phone", F("answer.wav", "audio/wav", wav(5))); await until(`select (answers->>'q1' ~ '\\.wav$')::text from submissions where homework_id='${spoken}' limit 1`, "true");
  await p.getByRole("button", { name: X("Submit") }).click(); await p.getByRole("button", { name: X("Confirm submit") }).click(); await until(`select status from submissions where homework_id='${spoken}' limit 1`, "submitted"); await ctx.close();
});
await step(mentor, "a writing test with a map: seen only once the test is open", async () => {
  await mentor.goto(`${BASE}/homework/new/exam?kind=writing`); const m = mentor.locator("main"); await m.locator('input[maxlength="200"]').nth(1).or(m.locator('input[maxlength="200"]').first()).first().waitFor();
  await m.locator("div.p-5").nth(1).locator('input[maxlength="200"]').first().fill(title("map test"));
  const tasks = m.locator('textarea[maxlength="2000"]'); await tasks.nth(0).fill("The map below shows a village. Summarise the changes."); await tasks.nth(1).fill("Some people prefer cities. Discuss both views.");
  await give(m, "Add a picture", F("map.png", "image/png", map)); await shown(m.locator("img")); await m.locator('textarea[maxlength="1500"]').fill("A map with a bridge between A and B");
  await m.getByRole("button", { name: X("Save test") }).click(); await mentor.waitForURL(/assignments\/[0-9a-f-]{36}/); const id = mentor.url().match(/[0-9a-f-]{36}/)[0];
  await approve(am, id); const h = await assign(mentor, id, group); const path = sql(`select path from assignment_files where assignment_id='${id}'`);
  const sees = () => sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email='qa.student@linguabc.test'), 'role','authenticated')::text, true); set local role authenticated; select 'n='||count(*) from storage.objects where name='${path}'; rollback`).match(/n=(\d)/)[1];
  ok(sees() === "0", "the map can be opened before the test");
  await st.goto(`${BASE}/exam/homework/${h}`); await st.getByRole("button", { name: T("Start the test") }).click(); await shown(st.locator('img[alt^="A map with"]')); ok(sees() === "1", "not after it either");
  await st.screenshot({ path: `${process.env.QA_OUT ?? "/tmp/jamy-homework-qa"}/batch3-map-test.png` });
  await st.getByRole("button", { name: X("Hand in") }).first().click(); await st.getByRole("button", { name: X("Hand in") }).last().click(); await until(`select status from submissions where homework_id='${h}' limit 1`, "submitted");
});
await step(mentor, "a copy keeps the pictures; one taken out of the copy stays with the original", async () => {
  await mentor.goto(`${BASE}/homework/new/write?copy=${reading}`); await shown(card(mentor, 0).locator("img")); ok(await card(mentor, 1).locator("svg[role=img]").count() === 2, "no pies in the copy");
  await card(mentor, 0).getByRole("button", { name: T("Remove the picture") }).click(); await mentor.getByRole("button", { name: X("Save assignment") }).click(); await mentor.waitForURL(/assignments\/[0-9a-f-]{36}/);
  const copy = mentor.url().match(/[0-9a-f-]{36}/)[0]; ok(sql(`select count(*) from assignment_files where assignment_id='${copy}'`) === "3", "wrong files in the copy");
  await mentor.goto(`${BASE}/homework/assignments/${reading}`); await shown(mentor.locator('main img[alt="A large old building"]'));
});
await step(null, "nothing of this asked the AI", async () => { ok(sql("select count(*) from ai_requests") === spent, "an AI request was made"); });
if (keep) sql(`update center_ai_limits set valid_until = ${JSON.parse(keep).valid_until ? `'${JSON.parse(keep).valid_until}'` : "null"} where center_id='${center}'`);
await done();
