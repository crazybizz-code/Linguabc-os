// Pictures, documents and recordings of Library sets (0110), the authors' kit and the packing of sets with files. All files are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pictureSize, prepareFile, saysWhere } from "../../src/lib/library/files.ts";
import { bucketOf, FILES_BUCKET } from "../../src/lib/homework/files.ts";
import { readLibraryFile } from "../../src/lib/library/import.ts";
import { EXAMPLES } from "./fixtures/library-examples.mjs";
import { setFile } from "./fixtures/library.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)), PLAN = readFileSync(join(ROOT, "tests/ts/fixtures/library-files/sports-centre-plan.png"));
const run = (script, ...a) => { const r = spawnSync(process.execPath, ["--no-warnings", `scripts/${script}.mjs`, ...a], { cwd: ROOT, encoding: "utf8" }); return { code: r.status, out: r.stdout + r.stderr }; };
const u8 = (...x) => new Uint8Array(Buffer.concat(x.map((y) => Buffer.from(y)))), be = (n) => [n >> 8, n & 255];
const jpg = (w, h, more = []) => u8([0xff, 0xd8], more, [0xff, 0xc0], be(17), [8], be(h), be(w), Array(12).fill(0), [0xff, 0xda], Array(20).fill(0));
const exif = (tag) => { const t = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, tag & 255, tag >> 8, ...Array(10).fill(0), 0, 0, 0, 0]; return [0xff, 0xe1, ...be(8 + t.length), ...Buffer.from("Exif\0\0"), ...t]; };
const webp = (kind, rest) => u8("RIFF", [0, 0, 0, 0], "WEBP", kind, rest);

test("the size of a picture is read from the file itself", () => {
  assert.deepEqual(pictureSize("png", new Uint8Array(PLAN)), { w: 640, h: 560 });
  assert.deepEqual(pictureSize("jpg", jpg(800, 601)), { w: 800, h: 601 }); assert.deepEqual(pictureSize("jpg", jpg(800, 601, exif(0x0112))), { w: 800, h: 601 });
  assert.deepEqual(pictureSize("webp", webp("VP8X", [10, 0, 0, 0, 0, 0, 0, 0, 0x1f, 3, 0, 0x57, 2, 0, 0, 0, 0])), { w: 800, h: 600 });
  assert.deepEqual(pictureSize("webp", webp("VP8 ", [10, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 0x20, 3, 0x58, 2, 0, 0, 0])), { w: 800, h: 600 });
  const l = (799 | (599 << 14)) >>> 0; assert.deepEqual(pictureSize("webp", webp("VP8L", [10, 0, 0, 0, 0x2f, l & 255, (l >> 8) & 255, (l >> 16) & 255, l >>> 24, ...Array(9).fill(0)])), { w: 800, h: 600 });
  for (const e of ["png", "jpg", "webp"]) assert.equal(pictureSize(e, new Uint8Array(8)), null);
});

test("a file is stored by its content; wrong ones are named", async () => {
  const p = await prepareFile("plan.png", new Uint8Array(PLAN)), again = await prepareFile("other-name.png", new Uint8Array(PLAN));
  assert.match(p.path, /^library\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.png$/); assert.equal(p.path, again.path); assert.equal(p.bucket, "library-files"); assert.deepEqual([p.w, p.h], [640, 560]);
  assert.equal(bucketOf(p.path), "library-files"); assert.equal(bucketOf("00000000-0000-4000-8000-000000000001/x.png"), FILES_BUCKET);
  const a = await prepareFile("talk.mp3", u8("ID3", Array(50).fill(0))); assert.match(a.path, /^sets\/.+\.mp3$/); assert.equal(a.bucket, "library-audio");
  const wrong = async (name, b, re) => { const r = await prepareFile(name, b); assert.match(r.error ?? "none", re, name); assert.equal(r.path, undefined); };
  await wrong("Plan.png", new Uint8Array(PLAN), /name it like/); await wrong("plan.svg", u8("<svg/>"), /name it like/); await wrong("../plan.png", new Uint8Array(PLAN), /name it like/);
  await wrong("plan.jpg", new Uint8Array(PLAN), /another kind of file/); await wrong("small.jpg", jpg(100, 100), /100 x 100/); await wrong("huge.jpg", jpg(5000, 900), /5000 x 900/);
  await wrong("big.jpg", u8(jpg(800, 600), Buffer.alloc(3_200_000)), /larger than 3 MB/); await wrong("photo.jpg", jpg(800, 600, exif(0x8825)), /where it was taken/);
  assert.equal(saysWhere(jpg(800, 600, exif(0x0112))), false);
});

test("the kit: a schema for every kind, examples that pass their own check, nothing written over", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-")), out = join(dir, "kit");
  try {
    const w = run("library-kit", "write", out); assert.equal(w.code, 0, w.out); assert.equal(readdirSync(join(out, "schemas")).length, 12);
    for (const f of readdirSync(join(out, "schemas"))) { const s = JSON.parse(readFileSync(join(out, "schemas", f), "utf8")); assert.match(s.$schema, /json-schema/); assert.ok(s.properties || s.oneOf || s.anyOf, f); }
    const c = run("library-kit", "check", join(out, "examples")); assert.equal(c.code, 0, c.out); assert.match(c.out, new RegExp(`${Object.keys(EXAMPLES).length} items: ${Object.keys(EXAMPLES).length} correct, 0 to correct`)); assert.doesNotMatch(c.out, /WRONG|not named/);
    assert.ok(existsSync(join(out, "LIBRARY-AUTHORS.md"))); assert.equal(run("library-kit", "write", out).code, 2);
    // one file with its picture beside it; then without
    const one = join(out, "examples/listening_section.json"); assert.equal(run("library-kit", "check", one).code, 0);
    rmSync(join(out, "examples/sports-centre-plan.png")); const r = run("library-kit", "check", one); assert.equal(r.code, 1); assert.match(r.out, /sports-centre-plan\.png: choose this file/);
    writeFileSync(join(out, "examples/bad.png"), "no picture"); assert.match(run("library-kit", "check", join(out, "examples")).out, /WRONG  bad\.png: damaged/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the examples of the guide are right", () => {
  const guide = readFileSync(join(ROOT, "docs/LIBRARY-AUTHORS.md"), "utf8"), f = structuredClone(EXAMPLES.vocabulary_set), part = (key) => JSON.parse(`{${guide.match(new RegExp("```json\\n(\"" + key + "\"[^]*?)\\n```"))[1]}}`)[key];
  f.questions[4].data = part("data"); f.questions[5].image = part("image"); const [r] = readLibraryFile("x", JSON.stringify(f)); assert.deepEqual(r.errors, []);
  const g = structuredClone(EXAMPLES.vocabulary_set); g.groups[0] = part("groups")[0]; g.questions.forEach((q) => { if (q.type === "matching") g.answers[q.id].answer = 0; }); assert.deepEqual(readLibraryFile("x", JSON.stringify(g))[0].errors, []);
});

test("packing: a set with files gets a folder; a missing or damaged file is named; copies between sets are found", () => {
  const dir = mkdtempSync(join(tmpdir(), "sets-")), put = (n, v) => writeFileSync(join(dir, n), typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v));
  try {
    const look = setFile("writing_task", "C1", "01", "academic_1"); delete look.data; look.image = { file: "plan.png", alt: "A plan of a sports centre with four rooms." };
    const twin = setFile("grammar_set", "B1", "02"); twin.questions = structuredClone(setFile("grammar_set", "B1", "01").questions); twin.answers = setFile("grammar_set", "B1", "01").answers;
    const lost = setFile("speaking_task", "A1", "01"); lost.questions[0].image = { file: "lost.png", alt: "A picture that is not in the folder." };
    put("g1.json", setFile("grammar_set", "B1", "01")); put("g2.json", twin); put("w.json", look); put("s.json", lost); put("plan.png", PLAN); put("spare.pdf", "%PDF-1.4 made up"); put("m.json", setFile("mixed_set", "A2", "01"));
    const r = run("library-batches", dir), out = join(dir, "batches"), p = readFileSync(join(out, "problems.txt"), "utf8"); assert.equal(r.code, 1); assert.match(r.out, /5 items: 4 ready, 1 to correct/);
    assert.match(p, /s\.json[^]*lost\.png: choose this file/); assert.match(p, /questions are also in grammar-b1-001/); assert.match(p, /Not named by any file: spare\.pdf/);
    const names = readdirSync(out).filter((f) => f.startsWith("batch")); assert.deepEqual(names, ["batch-01-grammar.json", "batch-02-mixed.json", "batch-03-writing"]); assert.deepEqual(readdirSync(join(out, names[2])).sort(), ["batch-03-writing.json", "plan.png"]);
    assert.doesNotMatch(p + readFileSync(join(out, "review.csv"), "utf8"), /QA-MODEL|teacher note|accepted|QA choice/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
