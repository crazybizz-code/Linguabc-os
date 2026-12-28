// MP3, M4A and WAV from the teacher's upload to the student's result, and a
// student's own recording in each format up to the mentor's player. On a
// computer and on a phone-sized screen. Real phones are a staging step
// (docs/HOMEWORK-P0.md): no emulator here has their players.
// Playwright's Chromium has no AAC, so give a build that does, as Chrome has:
//   QA_CHROMIUM=<path> QA_OUT=<dir> node tests/e2e/audio-qa.mjs   (local stack, ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { signIn, step, write, approve, assign, ok, sql, sub, done, BASE, T, X, field } from "./homework/lib.mjs";
const [am, mentor, desk, phone] = await Promise.all([signIn("qa.am@linguabc.test"), signIn("qa.mentor@linguabc.test"), signIn("qa.student@linguabc.test"), signIn("qa.student@linguabc.test", true)]);
await phone.addInitScript(() => { delete window.MediaRecorder; });   // the browser inside Telegram: it can only take a file
const group = sql("select g.name from groups g join memberships m on m.id=g.mentor_id where m.role='mentor' order by g.created_at limit 1"), RUN = String(Date.now()).slice(-5);
const until = async (what, fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`waited for ${what}`); };
const dir = mkdtempSync(`${tmpdir()}/audio-qa-`), SECONDS = 4;
const make = (name, codec, ...more) => { const f = `${dir}/${name}`; execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=440:duration=${SECONDS}`, "-ac", "1", ...codec, ...more, f]); return { name, mimeType: { mp3: "audio/mpeg", m4a: "audio/x-m4a", wav: "" }[name.split(".").pop()] /* as Chrome says, or nothing */, buffer: readFileSync(f) }; };
const files = { mp3: make("lesson.mp3", ["-c:a", "libmp3lame", "-b:a", "64k"]), m4a: make("lesson.m4a", ["-c:a", "aac", "-b:a", "64k"]), wav: make("lesson.wav", ["-c:a", "pcm_s16le", "-ar", "16000"]) };
const alac = make("lossless.m4a", ["-c:a", "alac"]), adpcm = make("telephone.wav", ["-c:a", "adpcm_ms"]);
const give = async (where, label, file) => { const l = where.locator("label").filter({ hasText: T(label) }).first(); await where.locator(`[id="${await l.getAttribute("for")}"]`).setInputFiles(file); };
/** Plays the player on the page to its end; says how far it came. */
const playThrough = async (p, box) => { const a = box.locator("audio[src]").first(); await a.waitFor(); return a.evaluate((x) => new Promise((yes, no) => { x.muted = true; x.onended = () => yes(x.duration); x.onerror = () => no(new Error(`cannot play: ${x.error?.message}`)); setTimeout(() => no(new Error(`stopped at ${x.currentTime} of ${x.duration}`)), 15000); x.play().catch(no); })); };
ok(await desk.evaluate(() => new Audio().canPlayType('audio/mp4; codecs="mp4a.40.2"') !== ""), "this browser has no AAC: set QA_CHROMIUM");

let first = true;
for (const [ext, file] of Object.entries(files)) {
  let hw;
  await step(mentor, `${ext}: the teacher adds it and hears it; saved, approved, set`, async () => {
    const id = await write(mentor, { title: `AQ ${ext} ${RUN}`, skill: "listening", level: "A2", qs: [{ type: "gap", prompt: "The train leaves at ____.", accepted: ["nine"], words: 1 }], before: async (p) => {
      if (first) for (const bad of [alac, adpcm]) { await give(p.locator("main"), "Upload a recording", bad); await p.getByText(T("This recording does not play on every phone. Save it as MP3 and add it again.")).waitFor(); }
      first = false; await give(p.locator("main"), "Upload a recording", file); ok(Math.abs(await playThrough(p, p) - SECONDS) < 0.3, "the teacher hears only a part");
    } });
    await approve(am, id); hw = await assign(mentor, id, group); ok(sql(`select content->>'audio_path' from assignments where id='${id}'`).endsWith(`.${ext}`), "another file");
  });
  const p = ext === "wav" ? phone : desk;
  await step(p, `${ext}: the student hears all of it, answers and hands in; marked`, async () => {
    await p.goto(`${BASE}/student/homework/${hw}`); const s = await playThrough(p, p); ok(Math.abs(s - SECONDS) < 0.3, `${s} s`); await field(p, 0).locator("input").first().fill("nine");
    await p.getByRole("button", { name: X("Submit") }).click(); await p.getByRole("button", { name: X("Confirm submit") }).click(); await until("handing in", () => /submitted|reviewed/.test(sub(hw).status)); ok(Number(sub(hw).score) === 100, JSON.stringify(sub(hw)));
    await p.reload(); await playThrough(p, p); return `${s.toFixed(1)} s, again after the result`;
  });
}
let spoken;
await step(mentor, "mentor: sets a speaking task with one question for each format", async () => {
  const id = await write(mentor, { title: `AQ spoken ${RUN}`, skill: "speaking", level: "A2", qs: Object.keys(files).map((x) => ({ type: "speak", prompt: `Say something (${x}).`, secs: 60 })) });
  await approve(am, id); spoken = await assign(mentor, id, group);
});
await step(phone, "student, phone: adds a recording in each format, hears each, hands in", async () => {
  await phone.goto(`${BASE}/student/homework/${spoken}`);
  for (const [i, ext] of Object.keys(files).entries()) { await field(phone, i).getByRole("button", { name: T("Record your answer") }).click(); await give(field(phone, i), "Add a recording from your phone", files[ext]); await field(phone, i).locator("audio").waitFor(); ok(Math.abs(await playThrough(phone, field(phone, i)) - SECONDS) < 0.3, ext); }
  await phone.getByRole("button", { name: X("Submit") }).click(); await phone.getByRole("button", { name: X("Confirm submit") }).click(); await until("handing in", () => /submitted|reviewed/.test(sub(spoken).status));
  ok(["m4a", "mp3", "wav"].join() === Object.values(sub(spoken).answers).map((x) => x.split(".").pop()).sort().join(), JSON.stringify(sub(spoken).answers));
});
await step(mentor, "mentor: hears all three to the end", async () => {
  await mentor.goto(`${BASE}/homework/${spoken}`); const open = mentor.locator(`a[href*="${sub(spoken).id}"], button`).filter({ hasText: T("Review") }).first(); if (!(await mentor.locator("audio").count()) && await open.count()) await open.click();
  await mentor.locator("audio[src]").nth(2).waitFor(); for (let i = 0; i < 3; i++) ok(Math.abs(await mentor.locator("audio").nth(i).evaluate((x) => new Promise((yes, no) => { x.muted = true; x.onended = () => yes(x.duration); setTimeout(() => no(new Error(`stopped at ${x.currentTime}`)), 15000); x.play().catch(no); })) - SECONDS) < 0.3, `recording ${i + 1}`);
});
await done();
