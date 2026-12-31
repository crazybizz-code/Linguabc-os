// Helpers for the homework walks (docs/HOMEWORK-P0.md). LOCAL stack only
// (tests/e2e/local-stack.sh, `next start -p 3100`, fake-ai.mjs), synthetic
// people qa.*@linguabc.test only. Every step goes through the real pages.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, appendFileSync } from "node:fs";
import { uz } from "../../../src/i18n/uz.ts";
import { ru } from "../../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
export const BASE = "http://localhost:3100", PASS = "Qa-pass-12345";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
export const sql = (q) => execFileSync("psql", [DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
export const OUT = `${process.env.QA_OUT ?? "/tmp/jamy-homework-qa"}/`; mkdirSync(OUT, { recursive: true });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const forms = (en) => [en, uz[en], ru[en]].filter(Boolean).map((s) => esc(s).replace(/\\\{\w+\\\}/g, ".+")).join("|");
export const T = (en) => new RegExp(forms(en), "i"), X = (en) => new RegExp(`^\\s*(${forms(en)})\\s*$`, "i");
export const log = (s) => { console.log(s); appendFileSync(OUT + "results.log", s + "\n"); };
export const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM && { executablePath: process.env.QA_CHROMIUM }), args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", ...(process.env.QA_CHROMIUM ? ["--no-sandbox"] : [])] });   // QA_CHROMIUM: a build that plays AAC, for audio-qa
export async function signIn(email, mobile) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["microphone"] } : { viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', email); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  return p;
}
let n = 0, failed = 0;
/** Closes the browser; the exit code says whether every step passed. */
export async function done() { await browser.close(); log(failed ? `${failed} FAILED` : "all steps passed"); process.exitCode = failed ? 1 : 0; }
export async function step(page, name, fn) {
  try { const note = await fn(); log(`PASS  ${name}${note ? ` — ${note}` : ""}`); return true; }
  catch (e) { failed++; log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 330)}`); return false; }
  finally { if (page) await page.screenshot({ path: `${OUT}${process.argv[1].match(/([\w-]+)\.mjs/)[1]}-${String(++n).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 45)}.png`, fullPage: true }).catch(() => {}); }
}
export const ok = (c, m) => { if (!c) throw new Error(m); };

/** Writes an assignment in the real editor ("Write it yourself") and saves it. Returns its id. */
export async function write(page, { title, skill, level, course, passage, qs, before }) {
  await page.goto(`${BASE}/homework/new/write`);
  await page.locator('input[maxlength="200"]').first().fill(title);
  const sel = page.locator("select.w-full, select");
  await sel.nth(await indexOf(page, "listening")).selectOption(skill);
  await sel.nth(await indexOf(page, "C2")).selectOption(level);
  if (course) await sel.nth(await indexOf(page, "ielts_academic")).selectOption(course);
  if (passage) await page.locator('textarea[maxlength="30000"], textarea[maxlength="12000"]').first().fill(passage);
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    if (i > 0) { if (i === 1) await page.locator("details summary").filter({ hasText: T("Add question") }).click(); const add = page.locator("details").filter({ has: page.locator("[data-starter]") }); await (q.starter ? add.locator(`[data-starter="${q.starter}"]`) : add.locator("button").nth(["mc", "multi", "tfng", "ynng", "gap", "sentence", "matching", "headings", "open", "speak"].indexOf(q.type))).click(); }
    const card = page.locator("div.rounded-\\[18px\\].p-5").filter({ has: page.locator('option[value="tfng"]') }).nth(i);
    if (i === 0 && q.type !== "mc") {
      if (q.type === "matching" || q.type === "headings") throw new Error("put a list question second");
      await card.locator("select").first().selectOption(q.type);
    }
    if (q.starter) q.prompt = (await card.locator("textarea").first().inputValue()) + q.prompt;   // the ready-made instruction stays
    await card.locator("textarea").first().fill(q.prompt);
    if (q.type === "mc" || q.type === "multi") {
      const o = card.locator('input[maxlength="500"]:not([placeholder])');
      while (await o.count() < q.options.length) await card.getByText(/^\+ /).click();
      for (const [k, v] of q.options.entries()) await o.nth(k).fill(v);
      for (const k of [q.answer].flat()) await card.locator(`input[name="correct-q${i + 1}"]`).nth(k).check();
    }
    if (q.type === "tfng" || q.type === "ynng") await card.getByRole("button", { name: q.answer, exact: true }).click();
    if (q.type === "gap") {
      await card.locator("select").nth(1).selectOption(String(q.words ?? 3));
      for (const [k, v] of q.accepted.entries()) { if (k) await card.getByText(/^\+ /).click(); await card.locator('input[maxlength="120"]').nth(k).fill(v); }
    }
    if (q.type === "sentence") for (const [k, v] of q.accepted.entries()) { if (k) await card.getByText(/^\+ /).click(); await card.locator('input[maxlength="500"]').nth(k).fill(v); }
    if (q.type === "matching" || q.type === "headings") {
      const o = card.locator('input[maxlength="300"]');
      if (q.pool) { while (await o.count() < q.pool.length) await card.getByRole("button", { name: T("Add to the list") }).click(); for (const [k, v] of q.pool.entries()) await o.nth(k).fill(v); }
      await card.locator(`input[name="pool-q${i + 1}"]`).nth(q.answer).check();
    }
    if (q.task) await card.locator(`#task-q${i + 1}`).selectOption(q.task);
    if (q.marks) await card.locator(`#marks-q${i + 1}`).fill(String(q.marks));
    if (q.secs) await card.locator(`#secs-q${i + 1}`).selectOption(String(q.secs));
  }
  await before?.(page);
  await page.getByRole("button", { name: X("Save assignment") }).click();
  await page.waitForURL(/homework\/assignments\/[0-9a-f-]{36}/, { timeout: 15000 }).catch(async () => { throw new Error("not saved: " + (await page.locator(".sticky").last().innerText())); });
  return page.url().match(/[0-9a-f-]{36}/)[0];
}
async function indexOf(page, value) { return page.locator("select").evaluateAll((xs, v) => xs.findIndex((s) => [...s.options].some((o) => o.value === v || o.text === v)), value); }

export async function approve(am, id) { await am.goto(`${BASE}/homework/assignments/${id}`); await am.getByRole("button", { name: T("Approve") }).first().click(); for (let i = 0; i < 40; i++) { if (sql(`select status from assignments where id='${id}'`) === "approved") return; await am.waitForTimeout(250); } throw new Error("not approved"); }
export async function assign(page, id, group) {
  await page.goto(`${BASE}/homework/assignments/${id}`);
  await page.getByRole("button", { name: T("Set as homework") }).first().click();
  const d = page.locator("dialog[open]").last();
  if (group) await d.locator('[name="group_id"]').selectOption({ label: group });
  await d.getByRole("button", { name: X("Assign") }).click();
  const a = d.locator('a[href^="/homework/"]').first(); await a.waitFor();
  return (await a.getAttribute("href")).split("/").pop();
}
export const field = (page, i) => page.locator("fieldset").nth(i);
/** Answers homework in the student's own page, in order; null leaves one out. */
export async function answer(page, hw, answers, submit = true) {
  await page.goto(`${BASE}/student/homework/${hw}`);
  for (const [i, a] of answers.entries()) {
    if (a == null) continue;
    const f = field(page, i);
    if (Array.isArray(a)) for (const k of a) await f.locator("label").nth(k).click();
    else if (typeof a === "number") await f.locator("label").nth(a).click();
    else if (a === "REC") { await f.getByRole("button", { name: T("Record your answer") }).click(); await page.waitForTimeout(2500); await f.getByRole("button", { name: X("Stop") }).click(); await f.locator("audio").waitFor({ timeout: 15000 }); }
    else if (await f.locator("textarea").count()) await f.locator("textarea").fill(a);
    else await f.locator("input").first().fill(a);
  }
  if (!submit) return;
  await page.getByRole("button", { name: X("Submit") }).click();
  await page.getByRole("button", { name: X("Confirm submit") }).click();
  await page.locator("fieldset").first().waitFor({ state: "detached", timeout: 15000 });
}
/** After the deadline a teacher shows the right answers (0108), with the button on the homework page. */
export async function show(page, hw) {
  sql(`update homework set due_at = now() - interval '1 minute' where id='${hw}'`); await page.goto(`${BASE}/homework/${hw}`);
  await page.getByRole("button", { name: T("Show the right answers") }).click(); await page.locator("dialog[open]").last().locator('button[type="submit"]').click(); await page.getByRole("button", { name: T("Hide the right answers") }).waitFor();
}
export const sub = (hw) => JSON.parse(sql(`select row_to_json(x) from (select s.id, s.status, s.score, s.answers, s.feedback from submissions s where homework_id='${hw}' order by (status<>'not_started') desc limit 1) x`));
export const marks = (hw) => JSON.parse(sql(`select app.mark_map(a.content->'questions', k.answers, s.answers) from submissions s join homework h on h.id=s.homework_id join assignments a on a.id=h.assignment_id join assignment_keys k on k.assignment_id=a.id where h.id='${hw}' order by (s.status<>'not_started') desc limit 1`));
