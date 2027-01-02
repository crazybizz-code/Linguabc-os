// Texts that repeat each other, over a whole package and the Library at once (scripts/library-import.mjs). The database compares
// a new item with its own batch and with what is stored, so two new items of different batches meet only while they are being
// imported. Here the same rules (0094 app.text_grams, library_text; 0109 library_set_text, library_question_marks) are asked
// about every pair before anything is stored. It decides nothing: a person answers for each pair, in a file that belongs to these two texts.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { cell, parseCsv } from "./calibration/sheets.mjs";
import { sha } from "./library-guard.mjs";

const plain = (s) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), SPEAKER = /^[A-Z][A-Za-z0-9 .'-]{0,30}: /gm;
// the sentences the database leaves out of a set's questions (app.library_set_text)
const LEFT_OUT = /summari[sz]e the information by selecting and reporting the main features,?( and make comparisons where relevant)?|you should spend about \d+ minutes on this task|write (at least )?\d+( to \d+|-\d+)? words|write about the following topic|give reasons for your answer and include any relevant examples from your own knowledge or experience|discuss both (these )?views and give your own opinion|to what extent do you agree or disagree|do the advantages of this outweigh the disadvantages|you do not need to write any addresses|begin your letter( as follows)?|in your letter|you should say|some people (think|believe|say) that|the (chart|graph|table|diagram|map|plan|picture)s? below (show|give|illustrate|compare)s?( information about)?/gi;
// more instructions of the same kind, in the words our own tasks use. Only a hint for the reader: the pair is asked about all the same
const INSTRUCTION = /summari[sz]e the (main features|information)[^.?!|]*[.?!]?|(support|explain) your (response|answer|opinion|view)s? with (relevant )?(reasons|examples)[^.?!|]*[.?!]?|give (reasons|examples)[^.?!|]*[.?!]?|(and )?make (relevant )?comparisons( where relevant)?|discuss both (these )?views[^.?!|]*[.?!]?|do you agree or disagree\??/gi;

/** The text of an entry that is compared, as the database reads it. */
export function textOf(e) {
  if (e.material === "article" || e.material === "podcast" || /_test$/.test(e.material)) return [(e.body_html ?? "").replace(/<[^>]*>/g, " "), ...(Array.isArray(e.transcript) ? e.transcript : []).map((l) => l.text), ...(e.sections ?? []).map((s) => s.passage ?? ""),
    ...Object.entries(e.transcripts ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, t]) => t.replace(/^(Narrator:.*|\[[^\]]*\])$/gm, "").replace(SPEAKER, ""))].join(" ");
  return [e.passage ?? "", (e.script ?? "").replace(SPEAKER, ""), (e.questions ?? []).map((q) => q.prompt ?? "").join(" | ").replace(LEFT_OUT, " | ")].join(" ");
}
export const runsOf = (text) => { const w = plain(text).split(" "), out = new Set(); for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(" ")); return out; };
const isSet = (m) => !["article", "podcast"].includes(m) && !/_test$/.test(m);
export const marksOf = (e) => new Set(isSet(e.material) ? (e.questions ?? []).map((q) => JSON.stringify([q.type, plain(q.prompt), q.options ?? null, e.groups?.find((g) => g.id === q.group)?.options ?? null])) : []);
const both = (a, b) => { const [s, l] = a.size < b.size ? [a, b] : [b, a]; return [...s].filter((x) => l.has(x)); };
/** What two texts share, as whole pieces of text for a person to read. */
export function piecesOf(a, b) {
  const w = plain(a).split(" "), other = runsOf(b), hit = w.map(() => false); for (let i = 0; i + 5 <= w.length; i++) if (other.has(w.slice(i, i + 5).join(" "))) for (let k = i; k < i + 5; k++) hit[k] = true;
  const out = []; let now = []; for (let i = 0; i <= w.length; i++) { if (hit[i]) now.push(w[i]); else if (now.length) { out.push(now.join(" ")); now = []; } } return [...new Set(out)];
}
const share = (n, size) => (n >= 10 ? n / Math.max(size, 1) : 0), look = (x) => ({ ...x, text: textOf(x.entry), runs: runsOf(textOf(x.entry)), marks: marksOf(x.entry), code: sha(JSON.stringify(x.entry)) });
/** Every pair one of the two sides of which the database would ask about: items against each other and against `others` of the Library. Entries: { external_id, title, entry }. */
export function similarPairs(items, others = []) {
  const list = items.map(look), all = [...list, ...others.map(look)], out = [];
  list.forEach((a, i) => { for (const b of all.slice(i + 1)) {
    const n = both(a.runs, b.runs).length, q = both(a.marks, b.marks).length, most = Math.max(share(n, a.runs.size), share(n, b.runs.size)); if (most < 0.15 && q < 3) continue;
    const [x, y] = [a, b].map((s) => runsOf(s.text.replace(INSTRUCTION, " | "))), left = both(x, y).length;
    out.push({ a: a.external_id, b: b.external_id, titles: [a.title, b.title], percent: [a, b].map((s) => Math.round((100 * n) / Math.max(s.runs.size, 1))), questions: q, rest: Math.round((100 * left) / Math.max(Math.min(x.size, y.size), 1)), shared: piecesOf(a.text, b.text), code: sha([a.code, b.code].sort().join()).slice(0, 16) });
  } });
  return out.sort((x, y) => Math.max(...y.percent) - Math.max(...x.percent));
}
/** What is stored, as entries: for the Library's own items, which are in no package. */
export const storedEntry = (kind, r, k) => (kind === "library_items" ? { material: r.kind, body_html: r.body_html, transcript: r.transcript } : kind === "library_tests" ? { material: `${r.skill}_test`, sections: r.sections, transcripts: k?.transcripts } : { material: r.kind, passage: r.content?.passage, script: k?.transcript, questions: r.content?.questions, groups: r.content?.groups });

// ------------------------------------------------------------------ what a person said about each pair
const HEAD = ["item", "similar to", "percent of item", "percent of the other", "same questions", "percent without usual instructions", "text they share", "code", "decision (different / repeat)", "read by and date", "why"], ROOT = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
export function readDecisions(file) {
  if (!existsSync(file)) return []; const rows = parseCsv(readFileSync(file, "utf8")), get = (r, h) => (r[h] ?? "").trim();
  if (!rows.length || HEAD.some((h) => !(h in rows[0]))) throw new Error(`${basename(file)} is not a list of similar texts`);
  return rows.map((r) => ({ row: HEAD.map((h) => r[h]), code: get(r, "code"), decision: get(r, HEAD[8]).toLowerCase(), by: get(r, HEAD[9]), why: get(r, "why") }));
}
/** What is still open for these pairs. A decision counts only for exactly these two texts, signed, with a reason. */
export function openPairs(pairs, decisions) {
  return pairs.flatMap((p) => { const d = decisions.filter((x) => x.code === p.code); const why = !d.length || d.every((x) => !x.decision) ? "nobody has answered" : d.length > 1 ? "answered twice" : d[0].decision === "repeat" ? "a person says it repeats the other: take one of them out" : d[0].decision !== "different" ? `"${d[0].decision}" is not an answer` : !/\S.*,.*\d/.test(d[0].by) ? "say who read it, and the date (name, 2 January)" : d[0].why.length < 5 ? "say why" : null; return why ? [{ ...p, why }] : []; });
}
/** Writes the pairs that are not in the file yet below the ones that are. The file has text of the Library in it: never in this public repository. */
export function writePairs(file, pairs) {
  const at = resolve(file), dir = realpathSync(dirname(at)); if (dir === ROOT || dir.startsWith(ROOT + sep)) throw new Error("the list of similar texts has to be outside this public repository");
  const old = readDecisions(at), fresh = pairs.filter((p) => !old.some((d) => d.code === p.code)); if (!fresh.length) return 0;
  const rows = [HEAD, ...old.map((d) => d.row), ...fresh.map((p) => [p.a, p.b, p.percent[0], p.percent[1], p.questions, p.rest, p.shared.join(" / "), p.code, "", "", ""])];
  writeFileSync(join(dir, basename(at)), "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", { mode: 0o600 }); return fresh.length;
}
