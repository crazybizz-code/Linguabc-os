// The mentors' marking sheets: blind, one for each mentor, each in its own
// random order with its own numbers. Pure. Tested in tests/ts/calibration.test.mjs.
import { isBand, shuffled, SPEAKING_CRITERIA, WRITING_CRITERIA } from "./metrics.mjs";

/** A cell a spreadsheet will not run as a formula, whatever a student wrote. */
export const cell = (v) => { const s = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };

export function parseCsv(text) {
  const rows = [[]]; let cur = "", quoted = false;
  const s = text.replace(/^\uFEFF/, ""), sep = /^[^\n"]*;/.test(s.split("\n")[0]) && !s.split("\n")[0].includes(",") ? ";" : ",";   // Excel in Russian saves with ;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cur); cur = ""; }
    else if (c === "\n") { rows.at(-1).push(cur.replace(/\r$/, "")); cur = ""; rows.push([]); }
    else cur += c;
  }
  rows.at(-1).push(cur);
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const names = (type) => (type === "speak" ? SPEAKING_CRITERIA : WRITING_CRITERIA);
/**
 * { sheets: { A: { open: csv, speak: csv }, B: ... }, key }. A sheet shows the
 * task, the question and the work. Not the level, the split, or that the other mentor
 * has the same work under another number. `key` stays with whoever runs this.
 */
export function mentorSheets(records, raters, seed) {
  const key = {}, sheets = {};
  for (const rater of raters) {
    sheets[rater] = {}; key[rater] = {};
    for (const type of ["open", "speak"]) {
      const mine = shuffled(records.filter((r) => r.type === type), `${seed}:${rater}:${type}`);
      if (!mine.length) continue;
      const head = ["number", "task", "question", ...(type === "open" ? ["material", "answer"] : ["recording"]), ...names(type), "Overall band", "minutes", "notes"];
      sheets[rater][type] = [head.map(cell).join(","), ...mine.map((r, i) => {
        const n = `${rater}-${type === "open" ? "W" : "S"}${String(i + 1).padStart(3, "0")}`;
        key[rater][n] = r.id;
        return [n, r.task ?? "", r.prompt, ...(type === "open" ? [r.passage ?? "", r.answer] : [`${n}.${r.audio_file.split(".").pop()}`]), ...names(type).map(() => ""), "", "", ""].map(cell).join(",");
      })].join("\r\n") + "\r\n";
    }
  }
  return { sheets, key };
}

const num = (s) => (s === "" || s === undefined ? null : Number(String(s).replace(",", ".")));
/** Puts the filled sheets' marks into the records. Nothing is filled in for a mentor: a gap is a problem. */
export function addMarks(records, key, filled) {
  const byId = new Map(records.map((r) => [r.id, { ...r, marks: [] }])), problems = [], seen = new Set();
  for (const [rater, rows] of Object.entries(filled)) for (const row of rows) {
    const id = key[rater]?.[row.number], r = byId.get(id);
    if (!r) { problems.push(`${rater}: unknown number "${row.number}"`); continue; }
    if (seen.has(`${rater}:${id}`)) { problems.push(`${rater}: ${row.number} is there twice`); continue; }
    seen.add(`${rater}:${id}`);
    const criteria = Object.fromEntries(names(r.type).map((n) => [n, num(row[n])])), band = num(row["Overall band"]), minutes = num(row.minutes);
    const bad = [...Object.entries(criteria), ["Overall band", band]].filter(([, v]) => !isBand(v)).map(([n]) => n);
    if (bad.length) { problems.push(`${row.number}: ${bad.join(", ")} must be a band from 0 to 9 in halves`); continue; }
    r.marks.push({ rater, band, criteria, blind: true, ...(minutes > 0 ? { minutes } : {}) });
  }
  for (const r of byId.values()) if (r.marks.length < 2) problems.push(`${r.id}: ${r.marks.length} of 2 mentors have marked it`);
  return { records: [...byId.values()], problems };
}
