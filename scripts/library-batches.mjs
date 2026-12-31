// Checks Jamy Library files and packs them for /platform/library. Free and
// offline: nothing is sent anywhere and no database is needed.
//
//   node --no-warnings scripts/library-batches.mjs library-content [--out library-content/batches] [--expect plan.txt]
//
// It reads every .json below the folder with the importer's own code
// (src/lib/library/import.ts), then looks at what no single file can show:
// the same id, title or text twice, and texts that share too much. Then it writes
//   batch-01-….json   at most 25 items and 4 MB each: choose ONE file in the
//                     importer, check, import, review, then take the next
//                     sets that come with pictures, documents or recordings: a folder
//                     batch-07-…/ with the .json and its files. Choose everything in it
//   review.csv        one row for each item, for the people who read it
//   problems.txt      what to send back to the authors. Names places (q7, s2),
//                     never a question, an answer or a text
// Only items without an error are packed. --expect: a list of external ids, one
// a line; the missing ones are named. Library content and keys stay out of git:
// this repository is public. A folder git would take is refused.
import { spawnSync } from "node:child_process";
import { existsSync, copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { MAX_BYTES, MAX_FILES, readLibraryFile } from "../src/lib/library/import.ts";
import { isSetMaterial, SET_MATERIALS } from "../src/lib/library/sets.ts";
import { mediaOf, walk as every } from "./library-kit.mjs";
import { cell } from "./calibration/sheets.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; }, die = (m) => { console.error(m); process.exit(2); };
const from = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")); if (!from || !existsSync(from)) die("give the folder with the library files");
const src = resolve(from), out = resolve(flag("out", join(src, "batches")));
for (const d of [src, out]) {   // inside a git folder, only where git ignores it
  const inside = spawnSync("git", ["-C", existsSync(d) ? d : src, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (inside.status === 0 && spawnSync("git", ["-C", inside.stdout.trim(), "check-ignore", "-q", join(d, "x.json")]).status !== 0) die(`${d} is in a git folder that would take these files, and the repository is public. Use library-content/ or a folder outside`);
}
if (existsSync(out) && readdirSync(out).length) die(`${out} is not empty: remove the old batches yourself, or give another --out`);

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return p === out || f.startsWith(".") ? [] : statSync(p).isDirectory() ? walk(p) : /\.json$/i.test(f) ? [p] : []; });
const media = await mediaOf(every(src, out)), items = [];
for (const p of walk(src).sort()) {
  const text = readFileSync(p, "utf8"); let raw; try { raw = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { raw = null; }
  const list = Array.isArray(raw) ? raw : [raw], name = relative(src, p);
  // one by one: the importer reads at most 25 items of a list
  list.forEach((x, i) => { const [c] = readLibraryFile(list.length > 1 ? `${name} #${i + 1}` : name, raw === null ? text : JSON.stringify(x), media.files); items.push({ ...c, raw: x }); });
}
if (!items.length) die("no .json files in this folder");

// ------------------------------------------------------------ between files
const good = () => items.filter((x) => !x.errors.length);
const twice = (key, say) => { const seen = new Map(); for (const x of good()) { const k = key(x); if (!k) continue; const first = seen.get(k); if (first) x.errors.push(say(first)); else seen.set(k, x); } };
const plain = (s) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();   // app.library_title, app.text_grams (0094)
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
twice((x) => x.external_id, (f) => `external_id: ${f.file} has the same one`);
twice((x) => JSON.stringify(sorted({ ...x.entry, external_id: 0, revision: 0 })), (f) => `content: the same as ${f.external_id}`);
twice((x) => `${x.material}|${isSetMaterial(x.material) ? x.entry.level : ""}|${plain(x.title)}`, (f) => `title: the same as ${f.external_id}`);
/** The words of an entry as app.library_text reads them: a test's announcements and the speakers' names left out. */
const textOf = (e) => [e.passage ?? "", (e.script ?? "").replace(/^[A-Z][A-Za-z0-9 .'-]{0,30}: /gm, ""), (e.body_html ?? "").replace(/<[^>]*>/g, " "), ...(e.transcript ?? []).map((l) => l.text), ...(e.sections ?? []).map((s) => s.passage ?? ""),
  ...Object.values(e.transcripts ?? {}).map((t) => t.replace(/^(Narrator:.*|\[[^\]]*\])$/gm, "").replace(/^[A-Z][A-Za-z0-9 .'-]{0,30}: /gm, ""))].join(" ");
const runs = (t) => { const w = plain(t).split(" "), s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(" ")); return s; };
const list = good(); for (const x of list) x.runs = runs(textOf(x.entry));
for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
  const [a, b] = [list[i], list[j]], [s, l] = a.runs.size < b.runs.size ? [a.runs, b.runs] : [b.runs, a.runs]; let n = 0; for (const r of s) if (l.has(r)) n++;
  if (n >= 10) for (const [x, y] of [[a, b], [b, a]]) if (n / x.runs.size >= 0.15) x.warnings.push(`${Math.round((100 * n) / x.runs.size)}% of its five-word runs are in ${y.external_id}: compare the two texts`);
}

// three questions with the same words and options: the database asks about those sets too
const asked = (e) => new Set((e.questions ?? []).map((q) => [q.type, plain(q.prompt), JSON.stringify(q.options ?? null), JSON.stringify(e.groups?.find((g) => g.id === q.group)?.options ?? null)].join("|")));
const sets = list.filter((x) => isSetMaterial(x.material)); for (const x of sets) x.asked = asked(x.entry);
for (let i = 0; i < sets.length; i++) for (let j = 0; j < i; j++) { let n = 0; for (const q of sets[i].asked) if (sets[j].asked.has(q)) n++; if (n >= 3) for (const [x, y] of [[sets[i], sets[j]], [sets[j], sets[i]]]) x.warnings.push(`${n} questions are also in ${y.external_id}: compare the two`); }

// ------------------------------------------------------------ batches: a kind at a time, tests in small ones (they are long to read)
mkdirSync(out, { recursive: true });
const ORDER = ["article", "podcast", "reading_test", "listening_test", ...SET_MATERIALS], SIZE = { article: MAX_FILES, podcast: MAX_FILES, reading_test: 5, listening_test: 5, ...Object.fromEntries(SET_MATERIALS.map((m) => [m, MAX_FILES])) }, MEDIA = 100, ROOM = MAX_BYTES - 100_000, batches = [];
for (const kind of ORDER) {
  let now = null;
  for (const x of good().filter((g) => g.material === kind).sort((a, b) => a.external_id.localeCompare(b.external_id))) {
    // the page sends the checked entries, a little larger than the file
    const size = Math.max(Buffer.byteLength(JSON.stringify(x.raw)), Buffer.byteLength(JSON.stringify(x.entry))) + 600;
    if (!now || now.items.length >= SIZE[kind] || now.bytes + size > ROOM || new Set([...now.media, ...(x.files ?? [])]).size > MEDIA) { now = { name: `batch-${String(batches.length + 1).padStart(2, "0")}-${kind.replace(/_(test|set|passage|section|task)$/, "")}.json`, items: [], bytes: 0, media: [] }; batches.push(now); }
    now.items.push(x); now.bytes += size; now.media = [...new Set([...now.media, ...(x.files ?? [])])]; x.batch = now.name;
  }
}
for (const b of batches) {
  const dir = b.media.length ? join(out, basename(b.name, ".json")) : out; mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, b.name), JSON.stringify(b.items.map((x) => x.raw))); for (const f of b.media) copyFileSync(media.from[f], join(dir, f));
}
const table = (rows) => "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
writeFileSync(join(out, "review.csv"), table([["batch", "external_id", "kind", "level", "title", "questions", "look at", "read by", "every key checked (yes)", "text is our own (yes)", "recording heard (yes)", "published on"],
  ...batches.flatMap((b) => b.items.map((x) => [b.name, x.external_id, [x.material, x.course].filter(Boolean).join(" "), x.raw.cefr ?? x.raw.level, x.title, isSetMaterial(x.material) ? x.entry.questions.length : Object.keys(x.raw.answers).length, x.warnings.join("; "), "", "", "", x.material === "podcast" || x.material === "listening_test" || x.entry.script ? "" : "not needed", ""]))]));
const bad = items.filter((x) => x.errors.length), warned = good().filter((x) => x.warnings.length);
const lines = [`${items.length} items: ${good().length} ready, ${bad.length} to correct`, "", ...bad.flatMap((x) => [`${x.file}${x.external_id ? ` (${x.external_id})` : ""}`, ...x.errors.map((e) => `  - ${e}`), ...x.warnings.map((w) => `  ? ${w}`), ""]), ...(warned.length ? ["Ready, but look at:", ...warned.flatMap((x) => [`${x.external_id}`, ...x.warnings.map((w) => `  ? ${w}`)]), ""] : [])];
if (media.problems.length) lines.push("Pictures, documents and recordings to correct:", ...media.problems.map((x) => `  - ${x}`), "");
const spare = Object.keys(media.files).filter((f) => !items.some((x) => x.files?.includes(f))); if (spare.length) lines.push(`Not named by any file: ${spare.join(", ")}`, "");
const want = flag("expect") ? readFileSync(flag("expect"), "utf8").split(/\s+/).filter(Boolean) : null, missing = want?.filter((w) => !good().some((x) => x.external_id === w)) ?? [];
if (missing.length) lines.push(`Missing from the plan: ${missing.join(", ")}`);
writeFileSync(join(out, "problems.txt"), lines.join("\n") + "\n");

console.log(lines[0]); for (const b of batches) console.log(`  ${b.name}: ${b.items.length} items, ${(b.bytes / 1e6).toFixed(2)} MB${b.media.length ? `, with ${b.media.length} files in a folder of its own` : ""}`);
const by = Object.groupBy(good(), (x) => `${[x.material, x.course].filter(Boolean).join(" ")} ${x.raw.cefr ?? x.raw.level}`); console.log(`  ${Object.entries(by).map(([k, v]) => `${k}: ${v.length}`).sort().join(", ")}`);
if (warned.length) console.log(`  ${warned.length} to look at`); if (missing.length) console.log(`  ${missing.length} of ${want.length} planned items are missing or have errors`);
console.log(`Written to ${out}: the batches, review.csv, problems.txt`); process.exit(bad.length || missing.length || media.problems.length ? 1 : 0);
