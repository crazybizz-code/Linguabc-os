import test from "node:test";
import assert from "node:assert/strict";
import { accept, extOf, fileProblem, looksLike } from "../../src/lib/homework/files.ts";
import { chartValues, examDraftOf, examQuestions, examProblem, blankExam, figureDraftOf, figureOf, figureProblem } from "../../src/lib/exams.ts";
import { storedGroups, storedQuestions, toDraftQuestion } from "../../src/lib/ai/draft-store.ts";
import { emptyQuestion } from "../../src/lib/ai/draft.ts";

const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const png = bytes("\x89PNG\r\n\x1a\n"), pdf = bytes("%PDF-1.7"), zip = bytes("PK\x03\x04"), m4a = bytes("\0\0\0\x20ftypM4A "), wav = bytes("RIFF....WAVE"), ogg = bytes("OggS");

test("a file is judged by its name, its size and what is really inside", () => {
  assert.equal(fileProblem("Map.PNG", 1000, png, ["picture"]), null);
  assert.equal(fileProblem("a.docx", 1000, zip, ["picture", "document"]), null);
  assert.equal(fileProblem("a.m4a", 40e6, m4a, ["audio"]), null);
  assert.equal(fileProblem("a.wav", 1000, wav, ["audio"]), null);
  assert.equal(fileProblem("a.mp3", 1000, Uint8Array.from([0xff, 0xfb, 0x90, 0]), ["audio"]), null);
  assert.match(fileProblem("a.pdf", 1000, png, ["document"]), /wrong extension/);
  assert.match(fileProblem("a.mp3", 1000, ogg, ["audio"]), /wrong extension/);
  assert.match(fileProblem("voice.ogg", 1000, ogg, ["audio"]), /MP3, M4A or WAV/);
  assert.match(fileProblem("a.pdf", 1000, pdf, ["picture"]), /PNG, JPG/);
  assert.match(fileProblem("x.svg", 10, bytes("<svg"), ["picture", "document"]), /PNG/);
  assert.match(fileProblem("a.pdf", 26 * 1024 * 1024, pdf, ["document"]), /25 MB/);
  assert.match(fileProblem("a.wav", 51 * 1024 * 1024, wav, ["audio"]), /50 MB/);
  assert.equal(extOf("photo.JPEG"), "jpg"); assert.equal(extOf("constructor"), null); assert.equal(looksLike("exe", png), false);
  assert.equal(accept("audio"), ".mp3,.m4a,.wav");
});

test("pie charts and processes: what can be drawn and what is refused", () => {
  const f = (chart, table) => figureOf({ chart, title: "", unit: "%", table });
  const pie = f("pie", "Fuel | 2015 | 2025\nGas | 70 | 55\nSun | 30 | 45");
  assert.deepEqual(chartValues(pie), [[70, 55], [30, 45]]); assert.equal(figureProblem(pie), null);
  assert.match(figureProblem(f("pie", "Fuel | %\nGas | 100")), /2 to 6 rows/);
  assert.match(figureProblem(f("pie", "Fuel | %\nGas | 0\nSun | 0")), /2 to 6 rows/);
  assert.match(figureProblem(f("pie", "F | %\n" + "abcdefg".split("").map((x) => `${x} | 5`).join("\n"))), /2 to 6 rows/);
  const steps = f("process", `Step | What happens\n1 | ${"x".repeat(150)}`);
  assert.equal(figureProblem(steps), null); assert.equal(chartValues(steps), null);
  assert.match(figureProblem(f("process", "A | B | C\n1 | 2 | 3")), /two columns/);
  assert.match(figureProblem(f("table", `A | B\n1 | ${"x".repeat(61)}`)), /same number of filled cells/);
  assert.equal(figureOf({ chart: "bar", title: "x", unit: "", table: "  " }), undefined);
  assert.deepEqual(figureOf(figureDraftOf(pie)), pie);
});

test("pictures and figures survive editing, on questions, shared lists and in a writing test", () => {
  const image = { path: "c/a.png", alt: "A map", w: 10, h: 20 }, figure = { chart: "pie", title: "T", unit: "%", table: "A | B\nx | 1\ny | 2" };
  for (const type of ["mc", "multi", "tfng", "gap", "matching", "open", "speak"]) {
    const [s] = storedQuestions([{ ...emptyQuestion("q1", type), prompt: "p", options: ["a", "b"], image, figure }]);
    assert.deepEqual(s.image, image, type); assert.equal(s.data.chart, "pie");
    const back = toDraftQuestion(s, undefined); assert.deepEqual(back.image, image); assert.deepEqual(back.figure, figure);
  }
  const [g] = storedGroups([{ id: "g1", instructions: " Label ", options: ["a", "", "b"], image, figure }], [{ ...emptyQuestion("q1", "matching"), group: "g1" }]);
  assert.deepEqual(g.image, image); assert.deepEqual(g.options, ["a", "b"]); assert.equal(g.data.title, "T");
  const plain = storedQuestions([{ ...emptyQuestion("q1", "mc"), prompt: "p" }])[0]; assert.ok(!("image" in plain) && !("data" in plain));
  const d = { ...blankExam("writing"), title: "Test", task1: "Describe", task2: "Discuss", image };
  assert.equal(examProblem(d), null); assert.deepEqual(examQuestions(d)[0].image, image);
  assert.deepEqual(examDraftOf("writing", "Test", "B2", examQuestions(d)).image, image);
  assert.ok(!("image" in examQuestions({ ...d, kind: "general" })[0]), "a letter has no picture");
});

test("recordings: AAC and plain WAV are taken; Apple Lossless and telephone codecs are not", async () => {
  const { playsEverywhere } = await import("../../src/lib/homework/files.ts"), { readFileSync } = await import("node:fs");
  const at = (f) => new Uint8Array(readFileSync(new URL(`./fixtures/audio/${f}`, import.meta.url)));
  for (const f of ["aac.m4a", "aac-fragmented.m4a", "chrome-opus.m4a"]) assert.ok(playsEverywhere("m4a", at(f)), f);
  const alac = at("aac.m4a"), i = Buffer.from(alac).indexOf("stsd"); alac.set(Buffer.from("alac"), i + 16); assert.equal(playsEverywhere("m4a", alac), false);
  const wav = (tag, before = []) => Uint8Array.from([...Buffer.from("RIFF\0\0\0\0WAVE"), ...before, ...Buffer.from("fmt "), 16, 0, 0, 0, tag & 255, tag >> 8, 1, 0]);
  assert.ok(playsEverywhere("wav", wav(1)) && playsEverywhere("wav", wav(0xfffe))); assert.equal(playsEverywhere("wav", wav(17)), false); assert.equal(playsEverywhere("wav", wav(17, [...Buffer.from("JUNK"), 3, 0, 0, 0, 0, 0, 0, 0])), false);
});
