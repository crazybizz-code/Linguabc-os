// Imports whole Jamy Library packages: the JSON files AND the recordings, pictures and documents that belong to
// them, so nobody uploads anything by hand (docs/LIBRARY-IMPORT.md). A package is a folder with manifest.json,
// content/ and audio/, or any folder of .json files with their files beside them, closed by SHA256SUMS.
//
//   node --no-warnings scripts/library-import.mjs seal   <folder>                   offline: writes SHA256SUMS, where the files were made
//   node --no-warnings scripts/library-import.mjs check  <package> [<package> …]    offline: files, checksums, the importer's own rules
//   node --no-warnings scripts/library-import.mjs plan   <package> …                 signs in, asks the database too. Imports nothing
//   node --no-warnings scripts/library-import.mjs import <package> …                 drafts and their recordings. NEVER publishes
//   node --no-warnings scripts/library-import.mjs verify <package> …                 reads everything back and compares it. Changes nothing
//   node --no-warnings scripts/library-import.mjs undo   <log file> …                removes what that import made and nobody has used since
//     --staging           needed for staging; import and undo also ask for the word STAGING
//     --production        needed for production, with the written approval (see library-guard.mjs: approvalProblems), a plan first and a typed line
//     --hold list.txt     recordings NOT to attach: a name a line (podcast-a1-01, listening-mock-01-s2), then a reason if you like
//     --update            on production: also correct drafts that are there already (a higher revision). An undo cannot bring the old text back
//     --replace           put a corrected recording in place of another one, drafts only
//     --similar list.csv  texts that repeat another one: written here pair by pair, and a person answers for each pair in it. There is no way to accept them all
//     --report file.json  what happened to each item. Has no question, answer, text or address in it
//
// It signs in as a Jamy platform admin with the PUBLISHABLE key and does what the pages do, through the same
// functions: import_library_batch, the storage rules, save_library_podcast, save_library_test, delete_library_…. It has
// no way around a check, never needs the secret key and calls no paid service. It cannot review or publish.
// Run it again after anything went wrong: what is already right stays as it is.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { MAX_BYTES, MAX_FILES, readLibraryFile } from "../src/lib/library/import.ts";
import { prepareFile } from "../src/lib/library/files.ts";
import { isSetMaterial } from "../src/lib/library/sets.ts";
import { approvalProblems, checkout, digestOf, exposed, issuerProblem, keyProblem, openLog, planned, readLog, seal, sha, sumsProblems, SUMS, targetOf, walk } from "./library-guard.mjs";
import { openPairs, readDecisions, similarPairs, storedEntry, writePairs } from "./library-similar.mjs";

export { sha, targetOf };
/** The name a recording is stored under, made from its content as src/lib/library/files.ts does: the same file is stored once. */
export const uuidOf = (hex) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

/** Playing time of an MP3, frame by frame. null: not an MP3 the player can count on (cut off, or something else). */
export function mp3Seconds(b) {
  let at = b.toString("latin1", 0, 3) === "ID3" ? 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127)) : 0, seconds = 0;
  const RATE = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], LOW = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  while (at + 4 <= b.length) {
    if (b.toString("latin1", at, at + 3) === "TAG") break;
    const v = (b[at + 1] >> 3) & 3, bits = b[at + 2] >> 4, hz = (b[at + 2] >> 2) & 3;
    if (b[at] !== 255 || (b[at + 1] & 0xe0) !== 0xe0 || v === 1 || ((b[at + 1] >> 1) & 3) !== 1 || !bits || bits === 15 || hz === 3) return null;
    const rate = [44100, 48000, 32000][hz] / (v === 3 ? 1 : v === 2 ? 2 : 4), samples = v === 3 ? 1152 : 576;
    const size = Math.floor((samples / 8) * (v === 3 ? RATE : LOW)[bits] * 1000 / rate) + ((b[at + 2] >> 1) & 1);
    if (at + size > b.length) return null;
    seconds += samples / rate; at += size;
  }
  return seconds || null;
}

/** The files a set names: found, checked as the page checks them, and the entry with the places they get. */
async function withFiles(name, source, find, bad) {
  const [c] = readLibraryFile(name, source), files = [], places = {}; if (c.errors.length || !c.files?.length) return { c, files };
  for (const n of c.files) {
    const at = find(n); if (!at) { bad(c.external_id, `${n} is not in the package`); continue; }
    const b = readFileSync(at), p = await prepareFile(n, new Uint8Array(b)); if (p.error) { bad(c.external_id, `${n}: ${p.error}`); continue; }
    if (n.endsWith(".mp3") && mp3Seconds(b) === null) { bad(c.external_id, `${n}: the recording is cut off or not an MP3`); continue; }
    places[n] = { path: p.path, ...(p.w && { w: p.w, h: p.h }) }; files.push({ name: n, bucket: p.bucket, path: p.path, mime: p.mime, sha: sha(b), bytes: b.length, file: at });
  }
  return { c: files.length === c.files.length ? readLibraryFile(name, source, places)[0] : c, files };
}
/** What needs a recording of its own: a podcast one, a Listening test one for each section, made from the script that is stored:
 *  a section's with the exam's announcements and pauses (listening-frame.ts), never the plain one in the file. */
const scriptsOf = (raw, c) => new Map(c.material === "podcast" ? [[null, raw.script]] : c.material === "listening_test" ? raw.sections.map((s) => [s.id, c.entry?.transcripts[s.id]]) : []);

/** Reads packages and says everything that is wrong. Offline. Items: { external_id, material, entry, audio: [{ name, section, sha, seconds, file, held }], files: [{ name, bucket, path, sha, file }] } */
export async function readPackages(dirs, hold = new Map()) {
  const items = [], problems = [], notes = [], seen = { id: new Map(), audio: new Map() };
  const bad = (who, what) => problems.push(`${who}: ${what}`), heard = (who, h) => { if (seen.audio.has(h)) bad(who, `the same recording as ${seen.audio.get(h)}`); seen.audio.set(h, who); };
  const known = (id, where) => { if (seen.id.has(id)) bad(id, `also in ${seen.id.get(id)}`); seen.id.set(id, where); };
  const add = (c, files, bytes) => {
    for (const w of c.warnings) notes.push(`${c.external_id}: ${w}`); for (const f of files) if (f.mime.startsWith("audio/")) heard(`${c.external_id} (${f.name})`, f.sha);
    const item = { external_id: c.external_id, material: c.material, title: c.title, entry: c.entry, bytes, audio: [], missing: [], files }; items.push(item);
    if (c.material === "listening_section" && !c.entry.recording) notes.push(`${c.external_id}: names no recording. It stays a draft`); return item;
  };
  for (const dir of dirs.map((d) => resolve(d))) {
    const at = (p) => { const f = resolve(dir, String(p)); return f.startsWith(dir + sep) && existsSync(f) && statSync(f).isFile() ? f : null; };
    if (!existsSync(dir) || !statSync(dir).isDirectory()) { bad(basename(dir), "there is no such folder"); continue; }
    if (exposed(dir)) { bad(basename(dir), "is inside this public repository and git does not ignore it. Move it out"); continue; }
    let m; try { m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")); } catch { m = null; }
    const used = new Set();
    if (!Array.isArray(m?.items)) {
      // ---------------- a folder of the importer page: .json files, one item or a list, their files beside them
      const wrong = sumsProblems(dir); if (wrong.length) { problems.push(...wrong); continue; }
      const all = walk(dir), lists = all.filter((f) => f.endsWith(".json") && basename(f) !== "manifest.json"); if (!lists.length) bad(basename(dir), "no .json files in this folder");
      for (const file of lists) {
        used.add(file); let raw; try { raw = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { bad(relative(dir, file), "This is not a JSON file."); continue; }
        const beside = (n) => { const f = join(dirname(file), n); if (basename(n) !== n || !existsSync(f)) return null; used.add(f); return f; };
        for (const [i, one] of (Array.isArray(raw) ? raw : [raw]).entries()) {
          const source = JSON.stringify(one), { c, files } = await withFiles(`${relative(dir, file)} #${i + 1}`, source, beside, bad), id = c.external_id ?? c.file;
          if (c.errors.length) { bad(id, c.errors.join("; ")); continue; } known(id, relative(dir, file));
          const item = add(c, files, Buffer.byteLength(source));
          for (const section of scriptsOf(one, c).keys()) {
            const who = section ? `${id}-${section}` : id, mp3 = beside(`${who}.mp3`); if (!mp3) { item.missing.push(who); notes.push(`${who}: no recording yet. It stays a draft`); continue; }
            const b = readFileSync(mp3), seconds = mp3Seconds(b); if (seconds === null) bad(who, "the recording is cut off or not an MP3"); heard(who, sha(b));
            notes.push(`${who}: nothing here says which script it was recorded from. Listen to it with the script`);
            item.audio.push({ name: who, section, sha: sha(b), bytes: b.length, seconds: Math.round(seconds ?? 0), file: mp3, held: hold.has(who) });
          }
        }
      }
      for (const f of all) if (!used.has(f) && /\.(mp3|m4a|wav|png|jpe?g|webp|pdf|docx)$/i.test(f)) bad(relative(dir, f), "is in the package but no item uses it");
      continue;
    }
    // ------------------ a package with a manifest
    for (const x of m.items) {
      const id = String(x.external_id), file = at(x.json_file);
      if (!file) { bad(id, "its JSON file is not in the package"); continue; }
      const text = readFileSync(file), own = [...(x.audio ?? []), ...(x.files ?? [])]; used.add(file); if (sha(text) !== x.json_sha256) bad(id, "the JSON file is not the one the manifest names (checksum)");
      let raw; try { raw = JSON.parse(text.toString("utf8").replace(/^\uFEFF/, "")); } catch { bad(id, "This is not a JSON file."); continue; } if (Array.isArray(raw)) { bad(id, "one item a file"); continue; }
      const { c, files } = await withFiles(basename(file), text.toString("utf8"), (n) => [join("audio", n), join("files", n), relative(dir, join(dirname(file), n))].map(at).find(Boolean) ?? null, bad);
      if (c.errors.length) { bad(id, c.errors.join("; ")); continue; }
      if (c.external_id !== id || c.material !== x.material) bad(id, "the manifest and the file name different items");
      known(id, basename(dir)); const item = add(c, files, text.length);
      for (const f of files) { used.add(f.file); const named = own.find((a) => a.name === f.name); if (!named) bad(id, `${f.name}: the manifest does not name it`); else if (named.sha256 !== f.sha || named.bytes !== f.bytes) bad(id, `${f.name}: is not the one the manifest names (checksum)`); }
      if (isSetMaterial(c.material)) { for (const a of own) if (!files.some((f) => f.name === a.name)) bad(id, `${a.name}: the item does not use it`); continue; }
      const wanted = scriptsOf(raw, c), plain = new Map((raw.sections ?? []).map((s) => [s.id, s.script]));
      for (const a of x.audio ?? []) {
        const section = a.section_id ?? null, who = String(a.name).replace(/\.mp3$/, ""), mp3 = at(join("audio", String(a.name)));
        if (!wanted.has(section) || item.audio.some((o) => o.section === section)) { bad(who, "there is no such section, or it has two recordings"); continue; }
        if (!mp3) { bad(who, "the recording is not in the package"); continue; }
        used.add(mp3); const b = readFileSync(mp3), h = sha(b), seconds = mp3Seconds(b);
        if (h !== a.sha256 || b.length !== a.bytes) bad(who, "the recording is not the one the manifest names (checksum)");
        if (seconds === null) bad(who, "the recording is cut off or not an MP3");
        else if (!(Math.abs(seconds - a.duration_seconds) <= 1.5)) bad(who, "the recording is not as long as the manifest says");
        // a corrected script must not keep the recording of the old one
        if (sha(wanted.get(section) ?? "") !== a.script_sha256) bad(who, section && sha(plain.get(section) ?? "") === a.script_sha256 ? "the recording has no exam announcements: it was made from the plain script" : "the recording was made from another version of the script");
        heard(who, h); item.audio.push({ name: who, section, sha: h, bytes: b.length, seconds: Math.round(seconds ?? 0), file: mp3, held: hold.has(who) });
      }
      for (const section of wanted.keys()) if (!item.audio.some((a) => a.section === section)) {
        const who = section ? `${id}-${section}` : id; item.missing.push(who);
        // missing on purpose is written in the manifest; anything else was lost on the way
        if ((x.missing_audio ?? []).includes(who) || (x.missing_audio ?? []).includes(section)) notes.push(`${who}: no recording yet. It stays a draft`); else bad(who, "its recording is missing and the manifest does not say so");
      }
    }
    for (const f of ["content", "audio", "files"].flatMap((d) => walk(join(dir, d)))) if (!used.has(f)) bad(relative(dir, f), "is in the package but not in the manifest");
    if (existsSync(join(dir, SUMS))) problems.push(...sumsProblems(dir));
  }
  const names = new Set(items.flatMap((x) => x.audio.map((a) => a.name))); for (const h of hold.keys()) if (!names.has(h)) bad(h, "is on the hold list, but there is no such recording of a podcast or a test (a set with its recording is left out whole)");
  return { items, problems, notes };
}

/** One kind at a time, as many as the database and one request take. */
export function batchesOf(items) {
  const out = [];
  for (const kind of [...new Set(items.map((x) => x.material))].sort()) {
    let now = null;
    for (const x of items.filter((i) => i.material === kind)) {
      const size = Math.max(x.bytes, Buffer.byteLength(JSON.stringify(x.entry))) + 600;
      if (!now || now.items.length >= (/_test$/.test(kind) ? 5 : MAX_FILES) || now.size + size > MAX_BYTES - 100_000) out.push((now = { kind, items: [], size: 0 }));
      now.items.push(x); now.size += size;
    }
  }
  return out;
}

const NOLOG = { add() {} };
const say = (e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 300);
const lost = (e) => /fetch failed|network|timeout|socket|ECONN|50[234]/i.test(say(e));
/** Once more after a lost connection. Everything sent here may be sent twice. */
async function again(fn) { for (let i = 0; ; i++) { let r; try { r = await fn(); } catch (e) { r = { error: e }; } if (!r.error || i >= 3 || !lost(r.error)) return r; await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i)); } }
const need = async (fn) => { const { data, error } = await again(fn); if (error) throw new Error(say(error)); return data; };

const SIMILAR = "The text repeats another one. Look at both, then confirm.";
/** Asks the database about every batch (dry run), or imports it. An import stops at the first batch that is refused.
 *  known(external_id, title): a person has said that these two are different. The database is told so only for a batch in which it asked about such pairs and nothing else. */
export async function importItems(db, items, { dryRun, known = () => false, log = NOLOG }) {
  const lines = [], dropped = []; let ok = true;
  const asked = (r) => r.report.flatMap((l) => (l.similar ?? []).map((s) => [l.external_id, s.title])), settled = (r) => asked(r).length > 0 && asked(r).every(([id, title]) => known(id, title)) && r.report.every((l) => l.action !== "refused" || (l.errors.length === 1 && l.errors[0] === SIMILAR));
  for (const b of batchesOf(items)) {
    if (!dryRun) await each(b.items.flatMap((x) => x.files), 4, (f) => store(db, f, f, log));
    const send = (accept) => { const p_batch = randomUUID(); if (!dryRun) log.add({ kind: "batch", batch: p_batch, items: b.items.map((x) => x.external_id) }); return need(() => db.rpc("import_library_batch", { p_batch, p_dry_run: dryRun, p_accept_similar: accept, p_items: b.items.map((x) => x.entry), p_errors: [] })); };
    let r = await send(false); if (!dryRun && r.outcome === "refused" && settled(r)) r = await send(true);
    for (const [id, title] of asked(r)) if (!known(id, title)) { r.outcome = "refused"; lines.push({ external_id: id, errors: [`the database finds text of "${title}" in it, and nobody has answered for this pair`] }); }
    lines.push(...r.report); dropped.push(...(r.dropped_audio ?? [])); if (r.outcome === "refused") { ok = false; if (!dryRun) break; }
  }
  return { ok, lines, dropped };
}

const PODCAST = "id, kind, title, description, level_min, level_max, topics, transcript, questions, vocabulary, discussion, status, audio_path, audio_url, duration_seconds", TEST = "id, skill, title, level, course, sections, status", SET = "id, kind, title, status, content";
/** What the Library holds now for an item, its key included (only a platform admin can read that). */
async function stored(db, item) {
  const l = await need(() => db.from("library_imports").select("item_id, test_id, set_id").eq("external_id", item.external_id).maybeSingle()); if (!l) return null;
  if (l.set_id) return { row: await need(() => db.from("library_sets").select(SET).eq("id", l.set_id).single()), key: await need(() => db.from("library_set_keys").select("answers").eq("set_id", l.set_id).single()), state: await need(() => db.rpc("library_review_state", { p_external_id: item.external_id })) };
  const row = await need(() => (l.item_id ? db.from("library_items").select(PODCAST).eq("id", l.item_id) : db.from("library_tests").select(TEST).eq("id", l.test_id)).single());
  const key = await need(() => (l.item_id ? db.from("library_answer_keys").select("answers").eq("item_id", l.item_id) : db.from("library_test_keys").select("answers, transcripts").eq("test_id", l.test_id)).single());
  return { row, key, state: await need(() => db.rpc("library_review_state", { p_external_id: item.external_id })) };
}
const placeOf = (item, a, row) => (item.material === "podcast" ? { bucket: "library-podcasts", path: `podcasts/${uuidOf(a.sha)}.mp3` } : { bucket: "library-audio", path: `tests/${row.id}/${uuidOf(a.sha)}.mp3` });
const pathIn = (item, a, row) => (item.material === "podcast" ? row.audio_path : row.sections.find((s) => s.id === a.section)?.audio_path) || null;
/** Everything but the recording: attaching must not change it. */
const rest = (s) => { const { audio_path, audio_url, duration_seconds, sections, ...row } = s.row; void audio_path; void audio_url; void duration_seconds; return { row, key: s.key, sections: sections?.map(({ audio_path: p, ...x }) => (void p, x)) }; };

/** Stores a file and reads it back: the bytes in the Library are the bytes of the package. What is there already is only compared. */
async function store(db, { bucket, path }, a, log = NOLOG) {
  const cut = path.lastIndexOf("/"), there = await need(() => db.storage.from(bucket).list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 2 }));
  if (!there.some((o) => o.name === path.slice(cut + 1))) {
    log.add({ kind: "upload", bucket, path, sha: a.sha });
    const { error } = await again(() => db.storage.from(bucket).upload(path, readFileSync(a.file), { contentType: a.mime ?? "audio/mpeg", upsert: false, cacheControl: "31536000" }));
    if (error && !/exists|duplicate/i.test(say(error))) throw new Error(say(error));
  }
  await same(db, { bucket, path }, a);
}
async function same(db, { bucket, path }, a) {
  const file = await need(() => db.storage.from(bucket).download(path));
  if (sha(Buffer.from(await file.arrayBuffer())) !== a.sha) throw new Error("the stored file is not the one of the package");
}

/** The recordings of one draft. Returns { state: "attached" | "already" | "refused" | "none", note }. */
export async function attach(db, item, { replace = false, log = NOLOG } = {}) {
  const wanted = item.audio.filter((a) => !a.held); if (!wanted.length) return { state: "none", note: item.audio.length ? "recording held back" : item.missing.length ? "no recording yet" : "" };
  const before = await stored(db, item); if (!before) return { state: "refused", note: "not in the Library" };
  const { row, key } = before, todo = wanted.filter((a) => pathIn(item, a, row) !== placeOf(item, a, row).path), other = todo.filter((a) => pathIn(item, a, row));
  if (!todo.length) { for (const a of wanted) await same(db, placeOf(item, a, row), a); return { state: "already", note: before.state.edited ? "has its recording, but the draft was edited in Jamy after the import" : "" }; }
  if (row.status !== "draft") return { state: "refused", note: `it is ${row.status}, not a draft` };
  if (before.state.edited) return { state: "refused", note: "the draft was edited in Jamy after the import. Record it there, or delete the draft and import it again" };
  if (other.length && !replace) return { state: "refused", note: `${other.map((a) => a.name).join(", ")}: it already has another recording (--replace)` };
  for (const a of todo) await store(db, placeOf(item, a, row), a, log);
  if (item.material === "podcast") {
    const [a] = todo, { bucket, path } = placeOf(item, a, row);
    await need(() => db.rpc("save_library_podcast", { p_id: row.id, p_title: row.title, p_description: row.description ?? "", p_level_min: row.level_min, p_level_max: row.level_max, p_topics: row.topics,
      p_transcript: row.transcript, p_questions: row.questions, p_answers: key.answers, p_vocabulary: row.vocabulary, p_audio_path: path, p_audio_url: db.storage.from(bucket).getPublicUrl(path).data.publicUrl, p_seconds: a.seconds }));
  } else {
    const path = new Map(todo.map((a) => [a.section, placeOf(item, a, row).path]));
    await need(() => db.rpc("save_library_test", { p_id: row.id, p_skill: row.skill, p_title: row.title, p_level: row.level, p_course: row.course, p_answers: key.answers, p_transcripts: key.transcripts,
      p_sections: row.sections.map((s) => (path.has(s.id) ? { ...s, audio_path: path.get(s.id) } : s)) }));
  }
  const after = await stored(db, item);
  if (after.state.edited || !isDeepStrictEqual(rest(after), rest(before))) throw new Error("something else than the recording changed: compare the draft with its file");
  if (wanted.some((a) => pathIn(item, a, after.row) !== placeOf(item, a, row).path)) throw new Error("the recording is not in its place");
  return { state: "attached", note: "" };
}

/** Compares the Library with the packages: text, questions and key (by the importer's own fingerprint), recordings (by their bytes). */
export async function verify(db, item) {
  const s = await stored(db, item); if (!s) return { ok: false, status: null, note: "not in the Library" };
  const notes = [], [line] = (await need(() => db.rpc("import_library_batch", { p_batch: randomUUID(), p_dry_run: true, p_accept_similar: true, p_items: [item.entry], p_errors: [] }))).report;
  if (line.action !== "unchanged") notes.push("the Library was filled from another version of this file"); if (s.state.edited) notes.push("edited in Jamy after the import");
  let sound = 0; for (const a of item.audio) {
    const now = pathIn(item, a, s.row), place = placeOf(item, a, s.row);
    if (a.held) { if (now) notes.push(`${a.name}: has a recording although it is on the hold list`); } else if (now !== place.path) notes.push(`${a.name}: ${now ? "has another recording" : "has no recording"}`);
    else { try { await same(db, place, a); sound++; } catch (e) { notes.push(`${a.name}: ${say(e)}`); } }
  }
  for (const f of item.files) try { await same(db, f, f); sound++; } catch (e) { notes.push(`${f.name}: ${say(e)}`); }
  return { ok: !notes.length, status: s.row.status, reviewed: s.state.reviewed, sound, note: notes.join("; "), ready: !s.state.problem };
}

const md5id = (x) => { const h = createHash("md5").update(`jamy-library/${x}`).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
const KINDS = [["library_items", "library_answer_keys", "item_id"], ["library_tests", "library_test_keys", "test_id"], ["library_sets", "library_set_keys", "set_id"]];
async function pages(get) { const out = []; for (let n = 0; ; n += 200) { const part = await need(() => get().range(n, n + 199)); out.push(...part); if (part.length < 200) return out; } }
/** A checksum of everything in the Library but the items named: their rows, keys, and who reviewed them. */
export async function snapshot(db, except = []) {
  const skip = new Set(except.flatMap((x) => [x, `jamy-${x}`, md5id(x)])), out = new Map();
  for (const [table, keys, id] of KINDS) {
    for (const r of await pages(() => db.from(table).select("*").order("id"))) if (!skip.has(r.id)) out.set(r.id, sha(JSON.stringify(r)));
    for (const r of await pages(() => db.from(keys).select("*").order(id))) if (!skip.has(r[id])) out.set(`${r[id]} key`, sha(JSON.stringify(r)));
  }
  for (const r of await pages(() => db.from("library_imports").select("*").order("external_id"))) if (!skip.has(r.external_id)) out.set(`${r.external_id} review`, sha(JSON.stringify(r)));
  return out;
}
/** The Library's items that are not of this package, for the comparison of texts. */
async function otherEntries(db, except) {
  const skip = new Set(except.flatMap((x) => [`jamy-${x}`, md5id(x)])), out = [], names = new Map((await pages(() => db.from("library_imports").select("external_id, item_id, test_id, set_id").order("external_id"))).map((l) => [l.item_id ?? l.test_id ?? l.set_id, l.external_id]));
  for (const [table, keys, id] of KINDS) { const k = table === "library_items" ? new Map() : new Map((await pages(() => db.from(keys).select(table === "library_tests" ? "test_id, transcripts" : "set_id, transcript").order(id))).map((r) => [r[id], r])); for (const r of await pages(() => db.from(table).select("*").order("id"))) if (!skip.has(r.id)) out.push({ external_id: names.get(r.id) ?? `in the Library: ${r.id}`, title: r.title, entry: storedEntry(table, r, k.get(r.id)) }); }
  return out;
}
const differs = (a, b) => [...a].filter(([k, v]) => b.get(k) !== v).map(([k]) => k);

/** What an undo of these log lines would remove, and what it leaves alone and why. Reads only. */
export async function undoPlan(db, lines) {
  const ours = new Set(lines.filter((l) => l.kind === "batch").map((l) => l.batch)), files = new Map(lines.filter((l) => l.kind === "upload").map((l) => [`${l.bucket}/${l.path}`, { bucket: l.bucket, path: l.path }])), made = new Set(), remove = [], keep = [];
  const some = async (list, get) => { const out = []; for (let i = 0; i < list.length; i += 50) out.push(...(await need(() => get(list.slice(i, i + 50))))); return out; };
  for (const b of await some([...ours], (ids) => db.from("library_import_batches").select("id, dry_run, outcome, report").in("id", ids))) if (!b.dry_run && b.outcome === "imported") for (const r of b.report) if (r.action === "create") made.add(`${b.id} ${r.external_id}`);
  const named = [...new Set(lines.filter((l) => l.kind === "batch").flatMap((l) => l.items))];
  const rows = await some(named, (ids) => db.from("library_imports").select("external_id, material, item_id, test_id, set_id, batch_id, imported_at, reviewed_at").in("external_id", ids));
  const shown = await some(rows.map((r) => r.item_id ?? r.test_id ?? r.set_id), (ids) => db.from("library_events").select("ref, at").eq("action", "published").in("ref", ids));
  await each(rows, 6, async (r) => {
    const id = r.item_id ?? r.test_id ?? r.set_id, why = (w) => keep.push({ external_id: r.external_id, why: w });
    if (!made.has(`${r.batch_id} ${r.external_id}`)) { why(ours.has(r.batch_id) ? "was there before and was corrected by this import" : "was not made by this import, or was imported again since"); return; }
    const s = await stored(db, r); if (!s) return;
    const sound = r.item_id ? [["library-podcasts", s.row.audio_path]] : r.test_id ? s.row.sections.map((x) => ["library-audio", x.audio_path]) : [];
    if (s.row.status !== "draft") why(`it is ${s.row.status}`); else if (r.reviewed_at) why("a person has reviewed it"); else if (shown.some((e) => e.ref === id && Date.parse(e.at) >= Date.parse(r.imported_at))) why("it was published before"); else if (s.state.edited) why("it was edited in Jamy");
    else if (sound.some(([b, p]) => p && !files.has(`${b}/${p}`))) why("it has a recording this import did not bring"); else remove.push({ external_id: r.external_id, id, rpc: r.set_id ? "delete_library_set" : r.test_id ? "delete_library_test" : r.material === "podcast" ? "delete_library_podcast" : "delete_library_article" });
  });
  const byId = (a, b) => (a.external_id < b.external_id ? -1 : 1); remove.sort(byId); keep.sort(byId);
  return { remove, keep, files: [...files.values()] };
}
/** Removes it: each draft is looked at once more, and the database has its own rules about what may be deleted. Then the files nobody names any more. */
export async function undo(db, lines, log = NOLOG) {
  const { remove } = await undoPlan(db, lines), gone = [], failed = [];
  for (const x of remove) {
    try { const now = await undoPlan(db, lines.filter((l) => l.kind !== "batch" || l.items.includes(x.external_id)).map((l) => (l.kind === "batch" ? { ...l, items: [x.external_id] } : l))); if (!now.remove.length) { failed.push({ external_id: x.external_id, why: now.keep[0]?.why ?? "it is gone" }); continue; }
      log.add({ kind: "delete", external_id: x.external_id }); await need(() => db.rpc(x.rpc, { p_id: x.id })); gone.push(x.external_id); } catch (e) { failed.push({ external_id: x.external_id, why: say(e) }); }
  }
  const { files, keep } = await undoPlan(db, lines); let removed = 0;
  // the storage rules refuse a file that anything still uses, homework too: it is simply not in the answer
  for (const bucket of new Set(files.map((f) => f.bucket))) { const paths = files.filter((f) => f.bucket === bucket).map((f) => f.path); for (let i = 0; i < paths.length; i += 100) removed += (await need(() => db.storage.from(bucket).remove(paths.slice(i, i + 100)))).length; }
  let left = 0; for (const f of files) { const cut = f.path.lastIndexOf("/"); if ((await need(() => db.storage.from(f.bucket).list(f.path.slice(0, cut), { search: f.path.slice(cut + 1), limit: 2 }))).length) left++; }
  log.add({ kind: "undone", items: gone.length, files: removed, left }); return { gone, failed, keep, removed, left };
}

async function each(list, n, fn) { const out = Array(list.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } })); return out; }
const ask = (q, hidden) => new Promise((ok) => { const r = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY }); if (hidden) r._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(q); }; r.question(q, (a) => { r.close(); if (hidden) process.stdout.write("\n"); ok(a.trim()); }); });

/** A platform admin's own session, with the code of the authenticator app when the account has one. */
export async function signIn(createClient, api, key, email, password, code) {
  const db = createClient(api, key, { auth: { persistSession: false } }), { error } = await db.auth.signInWithPassword({ email, password }); if (error) throw new Error(`Signing in: ${say(error)}`);
  const { data } = await db.auth.mfa.listFactors(), factor = data?.totp?.[0];
  if (factor) { const r = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: await code() }); if (r.error) throw new Error(`The code: ${say(r.error)}`); }
  const { data: admin } = await db.rpc("am_platform_admin");
  if (admin !== true) { await db.auth.signOut({ scope: "local" }); throw new Error("This account is not a Jamy platform admin."); }
  return db;
}

const say3 = (lines) => ["create", "update", "unchanged", "refused"].map((a) => `${lines.filter((l) => l.action === a).length} ${a}`).join(", ");
const lineOut = (l) => { for (const e of l.errors ?? []) console.log(`WRONG  ${l.external_id}: ${e}`); };
/** Names every pair of similar texts, puts the new ones into the list, and says which are open. */
function similarOut(pairs, file) {
  const open = openPairs(pairs, file ? readDecisions(file) : []), added = file ? writePairs(file, pairs) : 0;
  for (const p of pairs) console.log(`look   ${p.a} and ${p.b}: ${p.percent[0]}% and ${p.percent[1]}% of their text, ${p.questions} same questions; ${p.rest}% without the usual instructions: ${open.find((o) => o.code === p.code)?.why ?? "read, they are different"}`);
  console.log(`Similar texts: ${pairs.length} pairs, ${open.length} open${added ? `. ${added} written into ${file}` : ""}`);
  if (open.length) console.log(`WRONG  a person reads each open pair and answers in the list${file ? "" : " (--similar list.csv makes it)"}`); return open;
}

async function main() {
  const args = process.argv.slice(2), on = (n) => args.includes(`--${n}`), flag = (n) => (on(n) ? args[args.indexOf(`--${n}`) + 1] : undefined), stop = (m) => { console.error(`STOP: ${m}`); process.exit(2); };
  const [cmd, ...more] = args.filter((a, i) => !a.startsWith("--") && !["--hold", "--report", "--similar"].includes(args[i - 1]));
  const known = ["--staging", "--production", "--hold", "--update", "--replace", "--similar", "--report"], odd = args.find((a) => a.startsWith("--") && !known.includes(a)); if (odd) stop(`there is no ${odd}`);
  const list = flag("similar"); if (on("similar") && (!list || list.startsWith("--"))) stop("--similar: the file for the list");
  if (!["seal", "check", "plan", "import", "verify", "undo"].includes(cmd) || !more.length) stop("seal | check | plan | import | verify, then the package folders; undo, then the log files");
  if (cmd === "seal") { for (const d of more) console.log(`${d}: ${seal(d)} files written into ${SUMS}`); return; }

  // ---------------------------------------------- the files, offline
  const report = { command: cmd, at: new Date().toISOString(), items: {} }; let items = [], digest, old = [], bad = 0;
  if (cmd === "undo") {
    old = more.flatMap((f) => readLog(f)); const of = new Set(old.map((l) => l.digest).filter(Boolean)), at = new Set(old.map((l) => l.target).filter(Boolean));
    if (of.size !== 1 || at.size !== 1) stop("give the log of one package on one project"); [digest] = of; [report.target] = at;
  } else {
    const hold = new Map(on("hold") ? readFileSync(flag("hold"), "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean).map((l) => [l.split(/\s+/)[0].replace(/\.mp3$/, ""), l]) : []);
    const r = await readPackages(more, hold), count = (f) => r.items.reduce((n, x) => n + f(x), 0); items = r.items;
    for (const n of r.notes) console.log(`note   ${n}`); for (const p of r.problems) console.log(`WRONG  ${p}`);
    console.log(`${items.length} items, ${count((x) => x.audio.length + x.files.filter((f) => f.mime.startsWith("audio/")).length)} recordings, ${count((x) => x.files.filter((f) => !f.mime.startsWith("audio/")).length)} pictures and documents, ${count((x) => x.missing.length)} without a recording, ${hold.size} held back: ${r.problems.length ? `${r.problems.length} to correct` : "the packages are right"}`);
    if (r.problems.length || !items.length) process.exit(1); digest = digestOf(items); console.log(`Package number: ${digest}`); if (cmd === "check") { if (similarOut(similarPairs(items), list).length) process.exit(1); return; }
  }

  // ---------------------------------------------- where, and who allowed it
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "", target = targetOf(api), tool = checkout();
  if (!target) stop("NEXT_PUBLIC_SUPABASE_URL must be exactly the address of the local stack, of staging or of production"); const wrongKey = keyProblem(key, target); if (wrongKey) stop(wrongKey);
  for (const t of ["staging", "production"]) { if (target === t && !on(t)) stop(`this is ${t}: say --${t}`); if (target !== t && on(t)) stop(`this is not ${t}`); }
  if (cmd === "undo" && report.target !== target) stop(`this log is of ${report.target}, not of ${target}`); report.target = target;
  if (target === "production") { const no = approvalProblems(cmd, process.env, { digest, ...tool }); if (no.length) stop(`production needs\n  ${no.join("\n  ")}`); }
  const log = openLog(target, digest); if (cmd === "import" && target === "production" && !planned(log.lines(), { digest, head: tool.head })) stop("run plan --production with these files and this tool first (not older than a day)");
  const note = (kind, x) => log.add({ kind, target, digest, tool: tool.head, ...(target === "production" && { approved: process.env.LIBRARY_APPROVED, backup: process.env.BACKUP_VERIFIED }), ...x });
  const email = process.env.LIBRARY_EMAIL ?? (await ask("Platform admin, email: ")), password = process.env.LIBRARY_PASSWORD ?? (await ask("Password: ", true));
  const { createClient } = await import("@supabase/supabase-js"), db = await signIn(createClient, api, key, email, password, () => ask("Code from the authenticator app: "));
  const sure = async (what, word) => { if (target === "local") return true; const w = target === "staging" ? "STAGING" : `PRODUCTION ${word} ${digest.slice(0, 8)}`; if ((await ask(`${what} Type ${w}: `)) === w) return true; console.log("Nothing was changed."); bad++; return false; };
  try {
    const who = issuerProblem((await db.auth.getSession()).data.session?.access_token, api, target); if (who) throw new Error(who);
    const mine = cmd === "undo" ? old.filter((l) => l.kind === "batch").flatMap((l) => l.items) : items.map((x) => x.external_id);
    const untouched = async (before) => { const d = differs(before, await snapshot(db, mine)); if (d.length) { bad++; console.log(`WRONG  something else in the Library changed meanwhile: ${d.slice(0, 20).join(", ")}`); } else console.log(`Everything else in the Library is as it was (${before.size} rows compared).`); };
    if (cmd === "undo") {
      const before = await snapshot(db, mine), p = await undoPlan(db, old); for (const k of p.keep) console.log(`stays  ${k.external_id}: ${k.why}`);
      console.log(`To remove from ${target}: ${p.remove.length} drafts${p.remove.length ? ` (${p.remove.map((x) => x.external_id).join(", ")})` : ""}, and up to ${p.files.length} files. ${p.keep.length} items stay.`);
      if (await sure("This deletes them.", `UNDO ${p.remove.length}`)) {
        note("undo"); const r = await undo(db, old, log); for (const f of r.failed) { bad++; console.log(`WRONG  ${f.external_id}: ${f.why}`); }
        console.log(`Removed: ${r.gone.length} drafts, ${r.removed} files. ${r.left} files stay, something uses them.`); await untouched(before);
      }
    } else if (cmd === "verify") {
      const all = await each(items, 4, async (x) => [x, await verify(db, x).catch((e) => ({ ok: false, note: say(e) }))]);
      for (const [x, r] of all) { report.items[x.external_id] = r; if (!r.ok) { bad++; console.log(`WRONG  ${x.external_id}: ${r.note}`); } }
      const by = (k) => Object.entries(Object.groupBy(all, ([, r]) => String(r[k]))).map(([v, l]) => `${l.length} ${v}`).join(", ");
      console.log(`${all.length - bad} of ${all.length} are as in the packages; ${all.reduce((n, [, r]) => n + (r.sound ?? 0), 0)} files compared byte for byte; ${by("status")}; ${all.filter(([, r]) => r.reviewed).length} reviewed; not ready to publish: ${all.filter(([, r]) => !r.ready).map(([x]) => x.external_id).join(", ") || "none"}`);
    } else {
      // every batch is asked about before the first one is imported
      const pairs = similarPairs(items, await otherEntries(db, mine)), open = similarOut(pairs, list), answers = list ? readDecisions(list) : [], known = (id, title) => pairs.some((p) => (p.a === id && p.titles[1] === title) || (p.b === id && p.titles[0] === title));
      const dry = await importItems(db, items, { dryRun: true, known }); dry.lines.forEach(lineOut); console.log(`The database: ${say3(dry.lines)}`);
      const updates = dry.lines.filter((l) => l.action === "update").map((l) => l.external_id); let ok = dry.ok && !open.length;
      if (updates.length && target === "production" && !on("update")) { ok = false; console.log(`WRONG  would change drafts that are there already: ${updates.join(", ")} (--update)`); }
      if (!ok) { bad++; console.log("Nothing was imported."); }
      if (cmd === "plan") { note("plan", { ok, items: items.length }); console.log(`${ok ? "Nothing was imported. Next: import\n" : ""}Log: ${log.file}`); }
      else if (ok) {
        const before = await snapshot(db, mine), others = [...before.keys()].filter((k) => !/ (key|review)$/.test(k)).length;
        if (await sure(`${dry.lines.filter((l) => l.action === "create").length} new drafts for ${target}, where the Library has ${others} other items.`, String(items.length))) {
          note("import", { items: items.length, options: ["update", "replace"].filter(on), similar: pairs.map((p) => ({ a: p.a, b: p.b, code: p.code, by: answers.find((d) => d.code === p.code)?.by })) }); console.log(`Log: ${log.file}`);
          const done = await importItems(db, items, { dryRun: false, known, log }); done.lines.forEach(lineOut); for (const l of done.lines) report.items[l.external_id] = { import: l.action }; console.log(`Imported: ${say3(done.lines)}`);
          if (done.dropped.length) console.log(`note   ${done.dropped.length} files of the corrected drafts are not used any more. They stay in storage`);
          if (!done.ok) { bad++; console.log("A batch was refused; the ones before it are in. Correct it and run this again."); }
          else {
            const all = await each(items, 4, async (x) => [x, await attach(db, x, { replace: on("replace"), log }).catch((e) => ({ state: "failed", note: say(e) }))]);
            for (const [x, r] of all) { Object.assign(report.items[x.external_id], { recording: r.state, note: r.note }); if (["failed", "refused"].includes(r.state)) { bad++; console.log(`WRONG  ${x.external_id}: ${r.note}`); } else if (r.note) console.log(`note   ${x.external_id}: ${r.note}`); }
            const n = (s) => all.filter(([x, r]) => r.state === s && x.audio.length).length; console.log(`Recordings of podcasts and tests: ${n("attached")} items attached now, ${n("already")} had theirs, ${bad} to look at. Nothing was published.`);
          }
          await untouched(before); log.add({ kind: "end", bad });
        }
      }
    }
  } finally { await db.auth.signOut({ scope: "local" }).catch(() => {}); if (on("report")) writeFileSync(flag("report"), JSON.stringify(report, null, 1)); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(`STOP: ${say(e)}`); process.exit(1); });
