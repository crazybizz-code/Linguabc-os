// scripts/calibrate.mjs from the collecting sheet to the report, with
// invented answers, invented marks and stand-ins for the AI and the database.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerZdr } from "./fixtures/zdr.mjs";
import { cell, parseCsv } from "../../scripts/calibration/sheets.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let server, base, dir, asked = 0, price = 0.002;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), "calibrate-"));
  server = createServer((req, res) => {
    if (answerZdr(req, res)) return;
    let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => {
      res.setHeader("content-type", "application/json"); const name = req.url.split("/").pop();
      if (name === "claim_calibration_ai") return res.end("1");
      if (name !== "completions") return res.end(name === "" ? '{"paths":{"/rpc/claim_calibration_ai":{}}}' : "null");
      asked++; const p = JSON.parse(b).response_format.json_schema.schema.properties, crit = p.criteria?.items.properties.name.enum ?? ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"];
      const x = p.transcript && p.pronunciation ? { speech: true, transcript: "I went to the river", pronunciation: { band: 6, comment: "Clear.", unclear: [] }, delivery: ["steady"] } : { band: 6, criteria: crit.map((n) => ({ name: n, band: 6, comment: "c" })), corrections: [], feedback: "Good. Add an example.", flags: [] };
      res.end(JSON.stringify({ model: "fake/m", choices: [{ message: { content: JSON.stringify(x) } }], usage: { prompt_tokens: 9, completion_tokens: 9, cost: price } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const go = (cwd, args, input = "") => new Promise((resolve) => {
  const p = spawn(process.execPath, ["--no-warnings", join(ROOT, "scripts/calibrate.mjs"), ...args], { cwd: ROOT, env: { PATH: process.env.PATH, CALIBRATION_DIR: cwd, OPENROUTER_BASE_URL: base, OPENROUTER_API_KEY: "k", AI_STUDENT_PRIVACY: "confirmed", NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "s" } });
  let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.stdin.end(input); p.on("close", (code) => resolve({ code, out }));
});
const csv = (rows) => "\uFEFF" + [Object.keys(rows[0]), ...rows.map(Object.values)].map((r) => r.map(cell).join(",")).join("\r\n");
const LONG = "I went to the river with my brother and we stayed there for a long time because the weather was good. ".repeat(14).trim();
/** What a mentor's page saves: numbers and marks, no text. */
const fill = (home, folder, kind, band = "6") => { const rows = parseCsv(readFileSync(join(home, kind, "sheets", folder, `${folder}-${kind}.csv`), "utf8")); writeFileSync(join(home, kind, "returned", `${folder}-${kind}-marks.csv`), csv(rows.map((r) => ({ number: r.number, ...Object.fromEntries(Object.keys(r).filter((k) => /Response|Cohe|Resource|Accuracy|Pronunciation|Overall/.test(k)).map((k) => [k, band])), minutes: "4", notes: "" })))); return rows; };

test("writing and homework: collecting, four mentors, screening, gate, report, and the $8", async () => {
  const at = (...f) => join(dir, "writing", ...f), ok = async (step, ...a) => { const r = await go(dir, ["writing", step, ...a]); assert.equal(r.code, 0, `${step}: ${r.out}`); return r.out; }, no = async (why, step, ...a) => { const r = await go(dir, ["writing", step, ...a]); assert.notEqual(r.code, 0, step); assert.match(r.out, why); };
  await ok("start"); await no(/exists already/, "start"); assert.equal(parseCsv(readFileSync(at("collect.csv"), "utf8")).length, 120);
  const row = (i, more) => ({ id: `w${String(i + 1).padStart(3, "0")}`, task: ["Task 2", "homework", "task 1 academic", "Task 1 general"][i % 4], level: ["B1", "b2", "C1"][i % 3], first_language: i % 2 ? "Uzbek" : "Russian", question: "Is travel good?", material: "", answer: `${LONG} Number ${i}.`, consent_signed: "yes", names_removed: "ha", ...more });
  const save = (rows) => writeFileSync(at("collect.csv"), csv(rows));
  // every refusal at once, and nothing saved
  save([row(0, { consent_signed: "" }), row(1, { names_removed: "no" }), row(2, { task: "essay" }), row(3, { answer: "" }), row(4, { answer: "Call me +998 90 123 45 67" }), row(5), row(6, { answer: `${LONG} Number 5.` }), row(7, { level: "good" })]);
  for (const why of [/w001: consent/, /w002: anonymised/, /w003: task must be/, /w004: no answer/, /w005: the answer has a phone/, /w007: the same answer as w006/, /w008: level/]) await no(why, "collect"); assert.ok(!existsSync(at("data.json")));
  save(Array.from({ length: 16 }, (_, i) => row(i, i ? {} : { answer: "" }))); writeFileSync(at("answers/w001.txt"), `${LONG} From a file.`);
  assert.match(await ok("collect"), /16 answers, 4 of them homework[\s\S]*TOO FEW[\s\S]*HOMEWORK/);
  await no(/16 of 80/, "sheets"); await ok("sheets", "--rehearsal"); assert.deepEqual(readdirSync(at("sheets")).sort(), ["A1", "A2", "B1", "B2", "key.json"]); await no(/sheets are made already/, "collect");
  const seen = ["A1", "A2", "B1", "B2"].map((f) => fill(dir, f, "writing", f === "A1" ? "6.5" : "6").map((r) => r.number)); assert.deepEqual(seen.map((x) => x.length), [8, 8, 8, 8]); assert.equal(new Set(seen.flat()).size, 32, "each work once on A and once on B");
  const page = readFileSync(at("sheets/A1/A1-writing.html"), "utf8"); assert.doesNotMatch(page, /w0\d\d|holdout|"dev"|"B2"|Russian/, "blind: no id, split, level or language");
  rmSync(at("returned/B2-writing-marks.csv")); await no(/1 of 2 mentors/, "marks"); fill(dir, "B2", "writing"); await ok("marks");
  assert.equal(asked, 0, "all of that is free"); await ok("doctor");
  const stop = await go(dir, ["writing", "screen"], "no\n"); assert.notEqual(stop.code, 0); assert.match(stop.out, /at most \$4\.00[\s\S]*Nothing was sent/); assert.equal(asked, 0);
  const paid = await go(dir, ["writing", "screen"], "pay\n"); assert.equal(paid.code, 0, paid.out); assert.equal(asked, 5 * 6, "five candidates on the 6 development answers");
  await ok("dev", "--candidate", "terra", "--yes"); assert.equal(asked, 30, "nothing is paid for twice"); assert.match(await ok("compare"), /"suggested"|smallest/);
  await ok("gate", "--candidate", "terra", "--yes"); await no(/have served terra/, "gate", "--candidate", "mistral", "--yes"); await ok("probes", "--candidate", "terra", "--yes");
  await ok("comments", "--candidate", "terra"); await no(/may have ratings/, "comments", "--candidate", "terra");
  for (const n of [1, 2]) writeFileSync(at(`comments-${n}.csv`), csv(parseCsv(readFileSync(at(`comments-${n}.csv`), "utf8")).map((r) => ({ ...r, correct_1_5: "4", useful_1_5: String(2 + n) }))));
  const report = await ok("report", "--candidate", "terra"); assert.match(report, /NOT READY/); assert.match(report, /a stand-in AI made these results/); const full = JSON.parse(readFileSync(at("report-terra.json"), "utf8")); assert.deepEqual([full.feedback.correct, full.feedback.useful, full.probes.n], [4, 3.5, 9]);
  assert.match(await ok("status"), /16 collected \(4 homework\)[\s\S]*4 files back, 16 with both marks[\s\S]*spent on writing and speaking/);
  // the limit counts both kinds of work together
  mkdirSync(join(dir, "speaking"), { recursive: true }); writeFileSync(join(dir, "speaking/results-x-dev.json"), JSON.stringify({ rows: [{ usage: [{ cost: 7 }], earlier: [{ cost: 0.9 }, { cost: null }] }] }));
  const before = asked; await no(/new go-ahead is needed/, "probes", "--candidate", "terra", "--yes"); assert.equal(asked, before);
});

test("speaking: recordings by id, half a folder for each mentor, a STOP is looked at first", async () => {
  const home = join(dir, "second"), at = (...f) => join(home, "speaking", ...f), ok = async (step, ...a) => { const r = await go(home, ["speaking", step, ...a]); assert.equal(r.code, 0, `${step}: ${r.out}`); return r.out; };
  await ok("start"); for (let i = 1; i <= 4; i++) copyFileSync(join(ROOT, "tests/ts/fixtures/audio/chrome.webm"), at(`recordings/s00${i}.webm`));
  const rows = [1, 2, 3, 4, 5].map((i) => ({ id: `s00${i}`, task: "Part 2", level: "B1", first_language: "uzbek", question: `Talk about place ${i}.`, consent_signed: "yes", names_removed: "yes" }));
  writeFileSync(at("collect.csv"), csv(rows)); assert.match((await go(home, ["speaking", "collect"])).out, /s005: no recording/);
  writeFileSync(at("collect.csv"), csv(rows.slice(0, 4))); await ok("collect"); await ok("sheets", "--rehearsal");
  assert.deepEqual(readdirSync(at("sheets/B2")).sort(), ["B-S003.webm", "B-S004.webm", "B2-speaking.csv", "B2-speaking.html"]);
  for (const f of ["A1", "A2", "B1", "B2"]) fill(home, f, "speaking"); const f = at("returned/A1-speaking-marks.csv"); writeFileSync(f, readFileSync(f, "utf8").replace(/""$/m, '"STOP, he says his name"').replace(/"4",""/, '"4","STOP, he says his name"'));
  assert.match((await go(home, ["speaking", "marks"])).out, /STOP at A-S001/); await ok("marks", "--checked");
  const before = asked; await ok("screen", "--yes"); assert.ok(asked > before); assert.match((await go(home, ["speaking", "probes", "--candidate", "mimo+terra", "--yes"])).out, /needs its own traps/);
});
