// The mentors' marking page (scripts/calibration/page.mjs) in a real browser,
// opened from the disk as they will: marks survive a reload and come back
// from a saved file, a gap is noticed, the file fits `marks`, and what a
// student wrote is never run as code. No server, no network.
//   node --no-warnings tests/e2e/marking-page.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { markingPage } from "../../scripts/calibration/page.mjs";
import { addMarks, mentorSheets, parseCsv } from "../../scripts/calibration/sheets.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const dir = mkdtempSync(join(tmpdir(), "marking-")), browser = await chromium.launch();
try {
  const evil = `</script><script>window.bad=1</script><img src=x onerror="window.bad=1"> = I'm "here"\n\nNew   paragraph.`;
  const records = [...[1, 2, 3, 4].map((i) => ({ id: `w${i}`, type: "open", task: "writing_task2", prompt: "Is travel good? Discuss.", answer: `${evil} ${i}` })), { id: "s1", type: "speak", task: "speaking_part1", prompt: "Do you travel?", audio_file: "s1.webm" }];
  const { key, parts } = mentorSheets(records, ["A", "B"], "seed", 2), filled = { A: [], B: [] };
  for (const part of parts) {
    const name = `${part.folder}-${part.type}`, file = join(dir, `${name}.html`); writeFileSync(file, markingPage(name, part.type, part.rows, "seed"));
    if (part.type === "speak") copyFileSync("tests/ts/fixtures/audio/chrome.webm", join(dir, part.rows[0].recording));
    const p = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); await p.goto(pathToFileURL(file).href);
    const band = async (v, skip) => { for (const s of await p.locator("#marks select").all()) if (await s.getAttribute("name") !== skip) await s.selectOption(v); };
    if (part.type === "open") { assert.equal(await p.locator("#answer").textContent(), part.rows[0].answer); assert.equal(await p.evaluate(() => window.bad), undefined, "a student's text is text"); }
    else await p.waitForFunction(() => document.querySelector("audio").readyState > 0);
    if (process.env.SHOT && part === parts[0]) await p.screenshot({ path: process.env.SHOT });
    await band("6.5", "Overall band"); let asked = ""; p.once("dialog", (d) => { asked = d.message(); d.dismiss(); }); await p.getByText("Next →").click(); assert.match(asked, /Not all bands/); assert.match(await p.locator("#count").textContent(), /: 0 of/);
    await band("6"); await p.fill('textarea[name="notes"]', '=off "topic", yes'); await p.locator("textarea").blur(); await p.waitForTimeout(300); await p.reload(); assert.match(await p.locator("#count").textContent(), /: 1 of/, "remembered");
    for (let i = 1; i < part.rows.length; i++) { await p.locator("#all button").nth(i).click(); await band("6"); }
    const [d] = await Promise.all([p.waitForEvent("download"), p.click("#save")]), saved = join(dir, d.suggestedFilename()); await d.saveAs(saved);
    const t = readFileSync(saved, "utf8"); assert.ok(!/travel|I'm|paragraph/.test(t), "no student's text in what is sent back"); assert.match(await p.locator("#say").textContent(), /complete/); filled[part.rater].push(...parseCsv(t));
    const q = await (await browser.newContext()).newPage(); await q.goto(pathToFileURL(file).href); assert.match(await q.locator("#count").textContent(), /: 0 of/); await q.setInputFiles("#file", saved); await q.waitForFunction((n) => document.getElementById("count").textContent.includes(`${n} of ${n}`), part.rows.length); assert.equal(await q.inputValue('textarea[name="notes"]').then((v) => v.replace(/^'/, "")), '=off "topic", yes');
    assert.deepEqual(errors, []);
  }
  const r = addMarks(records, key, filled); assert.deepEqual(r.problems, []); assert.ok(r.records.every((x) => x.marks.length === 2 && x.marks.every((m) => m.band === 6)));
  console.log(`PASS  the marking page: ${parts.length} sheets marked, saved, read back and accepted`);
} finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
