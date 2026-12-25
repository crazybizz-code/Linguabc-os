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
const MAX_COLS = 256;             // no student list is wider; a made-up "ZZZZZZ1" must not reserve memory
const LAST_EXCEL_ROW = 1_048_576;
const TOO_MANY = "The file has more than 2,000 rows. Split it into smaller files.";
const UNREADABLE = "This file could not be read as .xlsx.";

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

/**
 * Rows keep their place, so sheet[i] is row i + 1 as Excel numbers it; empty
 * rows become []. Trailing empty cells and rows are dropped.
 */
function trim(rows: Sheet): Sheet {
  const out: Sheet = [];
  let filled = 0;
  for (const r of rows) {
    const row = (r ?? []).map((c) => (c ?? "").replace(/\u00a0/g, " ").trim());
    while (row.length && row[row.length - 1] === "") row.pop();
    out.push(row);
    if (row.length && ++filled > MAX_ROWS + 10) throw new Error(TOO_MANY);
  }
  while (out.length && out[out.length - 1].length === 0) out.pop();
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
  // The separator that splits the first few lines most: a title line above
  // the header ("O'quvchilar ro'yxati") has none, so one line is not enough.
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5);
  const delim = [";", "\t", ","].map((d) => [d, Math.max(...lines.map((l) => l.split(d).length), 1)] as const)
    .sort((a, b) => b[1] - a[1])[0][0];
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
type Entry = { method: number; size: number; local: number };
const MAX_INFLATED = 32 * 1024 * 1024;

/** The zip's directory. Nothing is inflated until a file is asked for. */
function unzip(buf: Buffer): (name: string) => Buffer | undefined {
  // End of central directory: the last 0x06054b50 within the final 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(UNREADABLE);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map<string, Entry>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error(UNREADABLE);
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    entries.set(name, { method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), local: buf.readUInt32LE(p + 42) });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  let inflated = 0;
  return (name) => {
    const e = entries.get(name);
    if (!e || e.local + 30 > buf.length) return undefined;
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.size);
    let out: Buffer;
    try {
      out = e.method === 0 ? data : e.method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_INFLATED - inflated }) : Buffer.alloc(0);
    } catch {
      throw new Error(UNREADABLE);
    }
    inflated += out.length;
    return out;
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function xmlText(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()];
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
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
  const file = unzip(buf);
  // Some tools write prefixed tags (<x:row>); drop the prefixes first.
  const read = (name: string) => file(name)?.toString("utf8").replace(/<(\/?)[A-Za-z]\w*:(?=[A-Za-z])/g, "<$1");
  const workbook = read("xl/workbook.xml") ?? "";
  const rels = read("xl/_rels/workbook.xml.rels") ?? "";
  const firstSheet = workbook.match(/<sheet\b[^>]*\bid="([^"]+)"/)?.[1];
  let target = "xl/worksheets/sheet1.xml";
  if (firstSheet) {
    const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${firstSheet}"`));
    const t = rel?.match(/Target="([^"]+)"/)?.[1];
    if (t) target = t.startsWith("/") ? t.slice(1) : `xl/${t}`;
  }
  const sheet = read(target);
  if (!sheet) throw new Error("The first sheet of this file is empty or could not be read.");

  const shared: string[] = [];
  const sst = read("xl/sharedStrings.xml") ?? "";
  for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(runs(m[1]));

  const rows: Sheet = [];
  let filled = 0;
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rNum = Number(rm[1].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1);
    if (rNum < 1 || rNum > LAST_EXCEL_ROW) throw new Error(UNREADABLE);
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
      const col = ref ? colIndex(ref) : row.length;
      if (col < MAX_COLS) row[col] = text;
    }
    if (row.some((c) => c?.trim()) && ++filled > MAX_ROWS + 10) throw new Error(TOO_MANY);
    rows[rNum - 1] = Array.from(row, (c) => c ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}
