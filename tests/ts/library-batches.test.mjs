// scripts/library-batches.mjs with made-up files: what is refused, how it is
// packed, and that nothing it writes for people carries a key or a text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_BYTES, readLibraryFile } from "../../src/lib/library/import.ts";
import { parseCsv } from "../../scripts/calibration/sheets.mjs";
import { article, listening, podcast, reading } from "./fixtures/library.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const run = (...a) => { const r = spawnSync(process.execPath, ["--no-warnings", "scripts/library-batches.mjs", ...a], { cwd: ROOT, encoding: "utf8" }); return { code: r.status, out: r.stdout + r.stderr }; };
const two = (n) => String(n).padStart(2, "0"), change = (f, go) => { const c = structuredClone(f); go(c); return c; };
const folder = (files) => { const dir = mkdtempSync(join(tmpdir(), "library-")); for (const [name, v] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), typeof v === "string" ? v : JSON.stringify(v)); } return dir; };

test("a clean set: 25 at once, tests in fives, every item once, and the importer takes each batch", () => {
  const dir = folder({ "articles.json": Array.from({ length: 30 }, (_, i) => article(two(i + 1), "B1", `a${i}q`)), "podcasts/one.json": podcast("01", "A2", "pod"), ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`tests/r${i}.json`, reading(two(i + 1), `rd${i}q`)])), "tests/l.json": listening("01", "li"), "plan.txt": "article-b1-01\nlistening-mock-01" });
  try {
    const r = run(dir, "--expect", join(dir, "plan.txt")); assert.equal(r.code, 0, r.out); assert.match(r.out, /38 items: 38 ready, 0 to correct/);
    const out = join(dir, "batches"), names = readdirSync(out).filter((f) => f.startsWith("batch")); assert.deepEqual(names, ["batch-01-article.json", "batch-02-article.json", "batch-03-podcast.json", "batch-04-reading.json", "batch-05-reading.json", "batch-06-listening.json"]);
    const seen = []; for (const n of names) { assert.ok(statSync(join(out, n)).size <= MAX_BYTES); const c = readLibraryFile(n, readFileSync(join(out, n), "utf8")); assert.ok(c.length <= 25); for (const x of c) { assert.deepEqual(x.errors, []); seen.push(x.external_id); } }
    assert.equal(new Set(seen).size, 38); const csv = readFileSync(join(out, "review.csv"), "utf8"); assert.equal(parseCsv(csv).length, 38); assert.doesNotMatch(csv + readFileSync(join(out, "problems.txt"), "utf8"), /because q|QA choice|accepted|rivera0qx/, "no key, question or text");
    assert.match(run(dir).out, /not empty/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("what is wrong is named and not packed; what is alike is shown; what is missing is listed", () => {
  const a = article("01", "B1", "alfa"), long = change(article("07", "B1", "gulf"), (f) => { f.body = f.body.replace("</p>", ` ${a.body.replace(/<[^>]+>/g, " ").split(" ").slice(0, 200).join(" ")}</p>`); });
  const dir = folder({ "1.json": a, "2.json": { ...article("01", "B1", "bravo") }, "3.json": { ...a, external_id: "article-b1-03" }, "4.json": { ...article("04", "B1", "delta"), title: ` ${a.title.toUpperCase()}!` }, "5.json": change(article("05", "B1", "echo"), (f) => { delete f.answers.q2; }), "6.json": "{ not json", "7.json": long, "plan.txt": "article-b1-01 article-b1-05 podcast-a1-01" });
  try {
    const r = run(dir, "--expect", join(dir, "plan.txt")), p = readFileSync(join(dir, "batches/problems.txt"), "utf8"); assert.equal(r.code, 1); assert.match(r.out, /7 items: 2 ready, 5 to correct/);
    for (const why of [/2\.json[^]*external_id: 1\.json has the same one/, /3\.json[^]*content: the same as article-b1-01/, /4\.json[^]*title: the same as article-b1-01/, /q2: no answer/, /not a JSON file/, /article-b1-07[^]*\d\d% of its five-word runs are in article-b1-01/, /Missing from the plan: article-b1-05, podcast-a1-01/]) assert.match(p, why);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a folder git would take is refused: the repository is public", () => { const r = run("tests/ts/fixtures"); assert.equal(r.code, 2); assert.match(r.out, /repository is public/); });
