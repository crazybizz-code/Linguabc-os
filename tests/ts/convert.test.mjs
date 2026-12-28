// Recordings as WAV for the speech models (src/lib/assessment/speech/convert.ts):
// the real ffmpeg on what each browser records. Synthetic sounds only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measureRecording } from "../../src/lib/assessment/duration.ts";
import { toWav } from "../../src/lib/assessment/speech/convert.ts";
import { readWav } from "../../src/lib/assessment/speech/wav.ts";

process.env.TMPDIR = mkdtempSync(join(tmpdir(), "convert-test-"));   // its own folder: other test files convert at the same time
const file = (n) => new Uint8Array(readFileSync(new URL(`fixtures/audio/${n}`, import.meta.url)));
const left = () => readdirSync(tmpdir()).filter((n) => n.startsWith("recording-"));

test("what Chrome, Safari and Firefox record becomes 16 kHz mono WAV of the same length, and nothing is left on disk", async () => {
  const before = left();
  for (const n of readdirSync(new URL("fixtures/audio/", import.meta.url))) {
    const from = file(n), copy = Uint8Array.from(from), wav = await toWav(from), w = wav && readWav(wav);
    assert.ok(w, n); assert.equal(w.rate, 16000, n);
    assert.ok(Math.abs(w.samples.length / w.rate - measureRecording(from).seconds) <= 1, n);
    assert.ok(w.samples.some((x) => Math.abs(x) > 200), `${n} has sound`);
    assert.deepEqual(from, copy, "the original is not changed");
  }
  assert.deepEqual(left(), before);
});

test("anything the recorder does not make never reaches ffmpeg; a damaged recording gives nothing", async () => {
  const webm = file("chrome.webm");
  for (const bad of [new Uint8Array(0), new TextEncoder().encode("#EXTM3U\nfile:///etc/passwd\n".repeat(50)), webm.subarray(0, 900), new Uint8Array(6 * 1024 * 1024)]) assert.equal(await toWav(bad), null);
});

test("ten at once", async () => {
  const all = await Promise.all(Array.from({ length: 10 }, () => toWav(file("aac.m4a"))));
  assert.ok(all.every(Boolean));
});
