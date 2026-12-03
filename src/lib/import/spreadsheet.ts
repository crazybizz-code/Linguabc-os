/**
 * Reads the first sheet of an .xlsx file, or a .csv file, into rows of text.
 *
 * No dependency: an .xlsx file is a zip of XML files, and Node's zlib can
 * inflate it. Only what a student list needs is read: cell text and numbers
 * of the first sheet. Formulas give their last saved value. Dates come back
 * as Excel day numbers; the caller turns them into dates where it expects
 * one.
 */
import { inflateRawSync } from "node:zlib";

export const MAX_BYTES = 4 * 1024 * 1024; // Vercel refuses request bodies over 4.5 MB
export const MAX_ROWS = 2000;

export type Sheet = string[][];

export function readSpreadsheet(name: string, bytes: Uint8Array): Sheet {
  if (bytes.length > MAX_BYTES) throw new Error("The file is larger than 4 MB.");
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) return trim(readXlsx(Buffer.from(bytes)));
  if (/\.xls$/i.test(name) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
    throw new Error("This is an old .xls file. Open it in Excel and save it as .xlsx, then upload again.");
  }
  return trim(readCsv(decodeText(bytes)));
}

/** Drop empty rows and empty trailing cells; stop at MAX_ROWS + 1 (header plus rows). */
function trim(rows: Sheet): Sheet {
  const out: Sheet = [];
  for (const r of rows) {
    const row = r.map((c) => (c ?? "").replace(/ /g, " ").trim());
    while (row.length && row[row.length - 1] === "") row.pop();
    if (row.length) out.push(row);
    if (out.length > MAX_ROWS + 1) throw new Error("The file has more than 2,000 rows. Split it into smaller files.");
  }
  return out;
}

// ------------------------------------------------------------------- CSV
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    // Russian Excel saves CSV as Windows-1251.
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

export function readCsv(text: string): Sheet {
  const nl = text.search(/\r?\n/);
  const firstLine = nl < 0 ? text : text.slice(0, nl);
  const delim = [";", "\t", ","].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Sheet = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// ------------------------------------------------------------------ XLSX
function unzip(buf: Buffer): Map<string, Buffer> {
  // End of central directory: the last 0x06054b50 within the final 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This file could not be read as .xlsx.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("This file could not be read as .xlsx.");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    const out = method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }) : null;
    if (out) files.set(name, out);
  }
  return files;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function xmlText(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()]);
}
/** All <t> runs inside one element (rich text has several). */
function runs(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += xmlText(m[1]);
  return out;
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readXlsx(buf: Buffer): Sheet {
  const files = unzip(buf);
  const workbook = files.get("xl/workbook.xml")?.toString("utf8") ?? "";
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  const firstSheet = workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  let target = "xl/worksheets/sheet1.xml";
  if (firstSheet) {
    const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${firstSheet}"`));
    const t = rel?.match(/Target="([^"]+)"/)?.[1];
    if (t) target = t.startsWith("/") ? t.slice(1) : `xl/${t}`;
  }
  const sheet = files.get(target)?.toString("utf8");
  if (!sheet) throw new Error("The first sheet of this file is empty or could not be read.");

  const shared: string[] = [];
  const sst = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(runs(m[1]));

  const rows: Sheet = [];
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rNum = Number(rm[1].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1);
    const row: string[] = [];
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1] ?? "n";
      const body = cm[2] ?? "";
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let text = "";
      if (type === "s" && v != null) text = shared[Number(v)] ?? "";
      else if (type === "inlineStr") text = runs(body);
      else if (type === "b") text = v === "1" ? "TRUE" : "FALSE";
      else if (v != null) text = xmlText(v);
      row[ref ? colIndex(ref) : row.length] = text;
    }
    rows[rNum - 1] = Array.from(row, (c) => c ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}
