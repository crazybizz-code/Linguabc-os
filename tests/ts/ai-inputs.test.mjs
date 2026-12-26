// What is sent to a paid AI is measured from the file itself first:
// a PDF's pages and a recording's length (docs/ASSESSMENT-ENGINE.md, "Audio").
// Fixtures are two-second tones: Chromium's own MediaRecorder output, and
// ffmpeg's Ogg and AAC. No speech, no student data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName } from "pdf-lib";
import { PdfUnreadable, pdfPages } from "../../src/lib/ai/pdf.ts";
import { webm } from "./fixtures/webm.mjs";
import { measureRecording } from "../../src/lib/assessment/duration.ts";

const audio = (f) => new Uint8Array(readFileSync(new URL(`fixtures/audio/${f}`, import.meta.url)));
const pdf = async (n, opts) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage(); return Buffer.from(await d.save(opts)); };

test("PDF pages: plain and compressed files count the same", async () => {
  for (const useObjectStreams of [false, true]) {
    for (const n of [1, 12, 13, 100]) assert.equal(await pdfPages(await pdf(n, { useObjectStreams })), n, `${n} ${useObjectStreams}`);
  }
  const hidden = await pdf(100, { useObjectStreams: true });
  assert.equal((hidden.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length, 0, "the old text search saw no pages in this file");
  assert.ok(await pdfPages(hidden, 12) > 12);
});

test("PDF pages: a page used many times, a tree that lies and one with a loop", async () => {
  const again = await PDFDocument.create(); again.addPage();
  const kids = again.catalog.Pages().Kids();
  for (let i = 0; i < 49; i++) kids.push(kids.get(0));
  assert.equal(await pdfPages(Buffer.from(await again.save())), 50);

  const lies = await PDFDocument.create(); lies.addPage(); lies.addPage();
  lies.catalog.Pages().set(PDFName.of("Count"), lies.context.obj(40));
  assert.equal(await pdfPages(Buffer.from(await lies.save())), 40, "the higher count wins");

  const loop = await PDFDocument.create(); loop.addPage();
  loop.catalog.Pages().Kids().push(loop.catalog.get(PDFName.of("Pages")));
  await assert.rejects(async () => pdfPages(Buffer.from(await loop.save())), PdfUnreadable);
});

test("PDF pages: what cannot be counted is refused, never guessed", async () => {
  const good = await pdf(3);
  const encrypted = Buffer.from((await pdf(3, { useObjectStreams: false })).toString("latin1").replace("/Root", "/Encrypt << /Filter /Standard /V 1 >> /Root"), "latin1");
  const bomb = deflateSync(Buffer.alloc(64 * 1024 * 1024));
  assert.ok(bomb.length < 100_000);
  const stream = (type) => Buffer.concat([Buffer.from(`%PDF-1.5\n1 0 obj\n<< /Type /${type} /N 1 /First 4 /Filter /FlateDecode /Length ${bomb.length} >>\nstream\n`), bomb, Buffer.from("\nendstream\nendobj\n")]);
  for (const [name, b] of Object.entries({
    "only a header": Buffer.from("%PDF-1.7\n"), "cut in half": good.subarray(0, good.length / 2), "no pages": await (async () => { const d = await PDFDocument.create(); return Buffer.from(await d.save({ addDefaultPage: false })); })(),
    encrypted, "unpacks to 64 MB": stream("ObjStm"), "the same, written with an escape": stream("Obj#53tm"),
  })) await assert.rejects(pdfPages(b), PdfUnreadable, name);
});

test("recordings: the length comes out of every format the recorder makes", () => {
  for (const [f, mime] of [["chrome.webm", "audio/webm"], ["chrome-opus.m4a", "audio/mp4"], ["firefox-like.ogg", "audio/ogg"], ["aac.m4a", "audio/mp4"], ["aac-fragmented.m4a", "audio/mp4"]]) {
    const r = measureRecording(audio(f));
    assert.ok(r && r.seconds > 1.9 && r.seconds < 2.3, `${f}: ${r?.seconds}`);
    assert.equal(r.mime, mime);
  }
});

test("recordings: a long file cannot pass for a short one", () => {
  const hour = webm(60_000);
  assert.ok(hour.length < 5 * 1024 * 1024, "an hour fits under the size limit");
  assert.equal(Math.round(measureRecording(hour).seconds), 3600);
  assert.equal(Math.round(measureRecording(webm(60_000, { claimed: 5000, step: 0 })).seconds), 3600, "whatever its header and times say");
  assert.equal(Math.round(measureRecording(webm(10, { step: 60_000 })).seconds), 540, "silence left out of the file still counts");
  // an AAC file whose table says each packet lasts almost no time
  const aac = Buffer.from(audio("aac.m4a")), at = aac.indexOf("stts");
  aac.writeUInt32BE(1, at + 16);
  assert.ok(measureRecording(new Uint8Array(aac)).seconds > 1.9);
});

test("recordings: what cannot be measured gives nothing", () => {
  const ok = audio("chrome.webm");
  const mp3 = new Uint8Array(4000); mp3.set([0xff, 0xfb, 0x90, 0x00]);
  for (const [name, f] of Object.entries({
    empty: new Uint8Array(0), zeros: new Uint8Array(4000), mp3, "cut short": ok.subarray(0, ok.length - 40), "another codec": webm(10, { codec: "A_VORBIS" }),
    "laced frames": (() => { const b = webm(1); b[b.length - 4] |= 0x02; return b; })(), "no packets": webm(0), "a packet over 120 ms": webm(1, { packet: [0x1b, 63, 0] }),
    "junk after an Ogg": new Uint8Array([...audio("firefox-like.ogg"), ...new Uint8Array(60)]),
  })) assert.equal(measureRecording(f), null, name);
});
