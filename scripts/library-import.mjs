// Imports whole Jamy Library packages: the JSON files AND the recordings that
// belong to them, so nobody uploads recordings by hand. A package is a folder
// with manifest.json, content/ and audio/ (docs/LIBRARY-IMPORT.md).
//
//   node --no-warnings scripts/library-import.mjs check  <package> [<package> …]    offline: files, checksums, the importer's own rules
//   node --no-warnings scripts/library-import.mjs plan   <package> …                 signs in, asks the database too. Imports nothing
//   node --no-warnings scripts/library-import.mjs import <package> …                 drafts and their recordings. NEVER publishes
//   node --no-warnings scripts/library-import.mjs verify <package> …                 reads everything back and compares it. Changes nothing
//     --staging           needed for staging; import also asks for the word STAGING
//     --hold list.txt     recordings NOT to attach: a name a line (podcast-a1-01, listening-mock-01-s2), then a reason if you like
//     --replace           put a corrected recording in place of another one, drafts only
//     --accept-similar    after a person compared the texts the database named
//     --report file.json  what happened to each item. Has no question, answer, text or address in it
//
// It signs in as a Jamy platform admin with the PUBLISHABLE key and does what the pages do, through the same
// functions: import_library_batch, the storage rules, save_library_podcast, save_library_test. It has no way
// around a check, never needs the secret key and calls no paid service. Production is refused, always.
// Run it again after anything went wrong: what is already right stays as it is.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { MAX_BYTES, MAX_FILES, readLibraryFile } from "../src/lib/library/import.ts";

const STAGING = "lgpxwpbaygwlaakajofb", PRODUCTION = "qycffcuuavtlojkxrkiz", LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/;
/** Where it may run. Anything that is not exactly one of the two is refused. */
export const targetOf = (api) => (api.includes(PRODUCTION) ? null : LOCAL.test(api) ? "local" : api === `https://${STAGING}.supabase.co` ? "staging" : null);
export const sha = (b) => createHash("sha256").update(b).digest("hex");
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

/** Reads packages and says everything that is wrong. Offline. Items: { external_id, material, entry, sha, audio: [{ name, section, sha, seconds, file, held }] } */
export function readPackages(dirs, hold = new Map()) {
  const items = [], problems = [], notes = [], seen = { id: new Map(), audio: new Map(), script: new Map() };
  const bad = (who, what) => problems.push(`${who}: ${what}`);
  for (const dir of dirs.map((d) => resolve(d))) {
    const at = (p) => { const f = resolve(dir, String(p)); return f.startsWith(dir + sep) && existsSync(f) && statSync(f).isFile() ? f : null; };
    let m; try { m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")); } catch { m = null; }
    if (!Array.isArray(m?.items)) { bad(basename(dir), "no manifest.json with items in this folder"); continue; }
    const used = new Set();
    for (const x of m.items) {
      const id = String(x.external_id), file = at(x.json_file);
      if (!file) { bad(id, "its JSON file is not in the package"); continue; }
      used.add(file); const text = readFileSync(file), [c, more] = readLibraryFile(basename(file), text.toString("utf8"));
      if (sha(text) !== x.json_sha256) bad(id, "the JSON file is not the one the manifest names (checksum)");
      if (more || c.errors.length) { bad(id, more ? "one item a file" : c.errors.join("; ")); continue; }
      if (c.external_id !== id || c.material !== x.material) bad(id, "the manifest and the file name different items");
      if (seen.id.has(id)) bad(id, `also in ${seen.id.get(id)}`); seen.id.set(id, basename(dir));
      for (const w of c.warnings) notes.push(`${id}: ${w}`);
      const raw = JSON.parse(text.toString("utf8").replace(/^\uFEFF/, "")), item = { external_id: id, material: c.material, title: c.title, entry: c.entry, bytes: text.length, audio: [], missing: [] };
      // what needs a recording: a podcast one, a Listening test one for each section, made from the script that is stored:
      // a section's with the exam's announcements and pauses (listening-frame.ts), never the plain one in the file
      const wanted = new Map(c.material === "podcast" ? [[null, raw.script]] : c.material === "listening_test" ? raw.sections.map((s) => [s.id, c.entry?.transcripts[s.id]]) : []);
      const plain = new Map((raw.sections ?? []).map((s) => [s.id, s.script]));
      for (const a of x.audio ?? []) {
        const section = a.section_id ?? null, who = String(a.name).replace(/\.mp3$/, ""), mp3 = at(join("audio", String(a.name)));
        if (!wanted.has(section) || item.audio.some((o) => o.section === section)) { bad(who, "there is no such section, or it has two recordings"); continue; }
        if (!mp3) { bad(who, "the recording is not in the package"); continue; }
        used.add(mp3); const b = readFileSync(mp3), h = sha(b), seconds = mp3Seconds(b);
        if (h !== a.sha256 || b.length !== a.bytes) bad(who, "the recording is not the one the manifest names (checksum)");
        if (seconds === null) bad(who, "the recording is cut off or not an MP3");
        else if (Math.abs(seconds - a.duration_seconds) > 1.5) bad(who, "the recording is not as long as the manifest says");
        // a corrected script must not keep the recording of the old one
        if (sha(wanted.get(section) ?? "") !== a.script_sha256) bad(who, section && sha(plain.get(section) ?? "") === a.script_sha256 ? "the recording has no exam announcements: it was made from the plain script" : "the recording was made from another version of the script");
        if (seen.audio.has(h)) bad(who, `the same recording as ${seen.audio.get(h)}`); seen.audio.set(h, who);
        item.audio.push({ name: who, section, sha: h, bytes: b.length, seconds: Math.round(seconds ?? 0), file: mp3, held: hold.has(who) });
      }
      for (const section of wanted.keys()) if (!item.audio.some((a) => a.section === section)) {
        const who = section ? `${id}-${section}` : id; item.missing.push(who);
        // missing on purpose is written in the manifest; anything else was lost on the way
        if ((x.missing_audio ?? []).includes(who) || (x.missing_audio ?? []).includes(section)) notes.push(`${who}: no recording yet. It stays a draft`); else bad(who, "its recording is missing and the manifest does not say so");
      }
      items.push(item);
    }
    const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)])) : []);
    for (const f of [...walk(join(dir, "content")), ...walk(join(dir, "audio"))]) if (!used.has(f) && !basename(f).startsWith(".")) bad(relative(dir, f), "is in the package but not in the manifest");
  }
  const names = new Set(items.flatMap((x) => x.audio.map((a) => a.name))); for (const h of hold.keys()) if (!names.has(h)) bad(h, "is on the hold list, but there is no such recording");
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

const mime = { contentType: "audio/mpeg", upsert: false, cacheControl: "31536000" };
const say = (e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 300);
const lost = (e) => /fetch failed|network|timeout|socket|ECONN|50[234]/i.test(say(e));
/** Once more after a lost connection. Everything sent here may be sent twice. */
async function again(fn) { for (let i = 0; ; i++) { let r; try { r = await fn(); } catch (e) { r = { error: e }; } if (!r.error || i >= 3 || !lost(r.error)) return r; await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i)); } }
const need = async (fn) => { const { data, error } = await again(fn); if (error) throw new Error(say(error)); return data; };

/** Asks the database about every batch (dry run), or imports it. Stops at the first batch that is refused. */
export async function importItems(db, items, { dryRun, acceptSimilar = false }) {
  const lines = [];
  for (const b of batchesOf(items)) {
    const p_batch = randomUUID(), r = await need(() => db.rpc("import_library_batch", { p_batch, p_dry_run: dryRun, p_accept_similar: acceptSimilar, p_items: b.items.map((x) => x.entry), p_errors: [] }));
    lines.push(...r.report); if (r.outcome === "refused") return { ok: false, lines };
  }
  return { ok: true, lines };
}

const PODCAST = "id, kind, title, description, level_min, level_max, topics, transcript, questions, vocabulary, discussion, status, audio_path, audio_url, duration_seconds", TEST = "id, skill, title, level, course, sections, status";
/** What the Library holds now for an item, its key included (only a platform admin can read that). */
async function stored(db, item) {
  const l = await need(() => db.from("library_imports").select("item_id, test_id").eq("external_id", item.external_id).maybeSingle()); if (!l) return null;
  const row = await need(() => (l.item_id ? db.from("library_items").select(PODCAST).eq("id", l.item_id) : db.from("library_tests").select(TEST).eq("id", l.test_id)).single());
  const key = await need(() => (l.item_id ? db.from("library_answer_keys").select("answers").eq("item_id", l.item_id) : db.from("library_test_keys").select("answers, transcripts").eq("test_id", l.test_id)).single());
  return { row, key, state: await need(() => db.rpc("library_review_state", { p_external_id: item.external_id })) };
}
const placeOf = (item, a, row) => (item.material === "podcast" ? { bucket: "library-podcasts", path: `podcasts/${uuidOf(a.sha)}.mp3` } : { bucket: "library-audio", path: `tests/${row.id}/${uuidOf(a.sha)}.mp3` });
const pathIn = (item, a, row) => (item.material === "podcast" ? row.audio_path : row.sections.find((s) => s.id === a.section)?.audio_path) || null;
/** Everything but the recording: attaching must not change it. */
const rest = (s) => { const { audio_path, audio_url, duration_seconds, sections, ...row } = s.row; void audio_path; void audio_url; void duration_seconds; return { row, key: s.key, sections: sections?.map(({ audio_path: p, ...x }) => (void p, x)) }; };

/** Stores a recording and reads it back: the bytes in the Library are the bytes of the package. */
async function store(db, { bucket, path }, a) {
  const { error } = await again(() => db.storage.from(bucket).upload(path, readFileSync(a.file), mime));
  if (error && !/exists|duplicate/i.test(say(error))) throw new Error(say(error));
  await same(db, { bucket, path }, a);
}
async function same(db, { bucket, path }, a) {
  const file = await need(() => db.storage.from(bucket).download(path));
  if (sha(Buffer.from(await file.arrayBuffer())) !== a.sha) throw new Error("the stored recording is not the one of the package");
}

/** The recordings of one draft. Returns { state: "attached" | "already" | "refused" | "none", note }. */
export async function attach(db, item, { replace = false } = {}) {
  const wanted = item.audio.filter((a) => !a.held); if (!wanted.length) return { state: "none", note: item.audio.length ? "recording held back" : item.missing.length ? "no recording yet" : "" };
  const before = await stored(db, item); if (!before) return { state: "refused", note: "not in the Library" };
  const { row, key } = before, todo = wanted.filter((a) => pathIn(item, a, row) !== placeOf(item, a, row).path), other = todo.filter((a) => pathIn(item, a, row));
  if (!todo.length) { for (const a of wanted) await same(db, placeOf(item, a, row), a); return { state: "already", note: before.state.edited ? "has its recording, but the draft was edited in Jamy after the import" : "" }; }
  if (row.status !== "draft") return { state: "refused", note: `it is ${row.status}, not a draft` };
  if (before.state.edited) return { state: "refused", note: "the draft was edited in Jamy after the import. Record it there, or delete the draft and import it again" };
  if (other.length && !replace) return { state: "refused", note: `${other.map((a) => a.name).join(", ")}: it already has another recording (--replace)` };
  for (const a of todo) await store(db, placeOf(item, a, row), a);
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
  return { ok: !notes.length, status: s.row.status, sound, note: notes.join("; "), ready: !s.state.problem };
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

async function main() {
  const args = process.argv.slice(2), on = (n) => args.includes(`--${n}`), flag = (n) => (on(n) ? args[args.indexOf(`--${n}`) + 1] : undefined), stop = (m) => { console.error(`STOP: ${m}`); process.exit(2); };
  const [cmd, ...more] = args.filter((a, i) => !a.startsWith("--") && !["--hold", "--report"].includes(args[i - 1]));
  const known = ["--staging", "--hold", "--replace", "--accept-similar", "--report"], odd = args.find((a) => a.startsWith("--") && !known.includes(a)); if (odd) stop(`there is no ${odd}`);
  if (!["check", "plan", "import", "verify"].includes(cmd) || !more.length) stop("check | plan | import | verify, then the package folders");
  const hold = new Map(on("hold") ? readFileSync(flag("hold"), "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean).map((l) => [l.split(/\s+/)[0].replace(/\.mp3$/, ""), l]) : []);
  const { items, problems, notes } = readPackages(more, hold), count = (f) => items.reduce((n, x) => n + f(x), 0);
  for (const n of notes) console.log(`note   ${n}`); for (const p of problems) console.log(`WRONG  ${p}`);
  console.log(`${items.length} items, ${count((x) => x.audio.length)} recordings, ${count((x) => x.missing.length)} without one, ${hold.size} held back: ${problems.length ? `${problems.length} to correct` : "the packages are right"}`);
  if (problems.length || !items.length) process.exit(1); if (cmd === "check") return;

  const api = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "", target = targetOf(api);
  if (!target) stop("NEXT_PUBLIC_SUPABASE_URL must be the local stack or staging. Production is refused"); if (/^sb_secret_/.test(key) || !key) stop("give the PUBLISHABLE key in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  if (target === "staging" && !on("staging")) stop("this is staging: say --staging"); if (target === "local" && on("staging")) stop("this is not staging");
  const email = process.env.LIBRARY_EMAIL ?? (await ask("Platform admin, email: ")), password = process.env.LIBRARY_PASSWORD ?? (await ask("Password: ", true));
  if (target === "staging" && cmd === "import" && (await ask(`Type STAGING to import ${items.length} items as drafts: `)) !== "STAGING") stop("nothing was changed");
  const { createClient } = await import("@supabase/supabase-js"), db = await signIn(createClient, api, key, email, password, () => ask("Code from the authenticator app: "));
  const report = { target, command: cmd, at: new Date().toISOString(), items: {} }; let bad = 0;
  try {
    if (cmd === "verify") {
      const all = await each(items, 4, async (x) => [x, await verify(db, x).catch((e) => ({ ok: false, note: say(e) }))]);
      for (const [x, r] of all) { report.items[x.external_id] = r; if (!r.ok) { bad++; console.log(`WRONG  ${x.external_id}: ${r.note}`); } }
      const by = (k) => Object.entries(Object.groupBy(all, ([, r]) => String(r[k]))).map(([v, l]) => `${l.length} ${v}`).join(", ");
      console.log(`${all.length - bad} of ${all.length} are as in the packages; ${all.reduce((n, [, r]) => n + (r.sound ?? 0), 0)} recordings compared byte for byte; ${by("status")}; not ready to publish: ${all.filter(([, r]) => !r.ready).map(([x]) => x.external_id).join(", ") || "none"}`);
    } else {
      const lineOut = (l) => { for (const e of l.errors ?? []) console.log(`WRONG  ${l.external_id}: ${e}`); for (const s of l.similar ?? []) console.log(`look   ${l.external_id}: ${s.percent}% of it is also in "${s.title}"`); };
      // every batch is asked about before the first one is imported
      const dry = await importItems(db, items, { dryRun: true, acceptSimilar: on("accept-similar") }); dry.lines.forEach(lineOut);
      const say3 = (lines) => ["create", "update", "unchanged", "refused"].map((a) => `${lines.filter((l) => l.action === a).length} ${a}`).join(", ");
      console.log(`The database: ${say3(dry.lines)}`); if (!dry.ok) { bad++; console.log("Nothing was imported."); }
      else if (cmd === "import") {
        const done = await importItems(db, items, { dryRun: false, acceptSimilar: on("accept-similar") }); done.lines.forEach(lineOut); for (const l of done.lines) report.items[l.external_id] = { import: l.action }; console.log(`Imported: ${say3(done.lines)}`);
        if (!done.ok) { bad++; console.log("A batch was refused; the ones before it are in. Correct it and run this again."); }
        else {
          const all = await each(items, 4, async (x) => [x, await attach(db, x, { replace: on("replace") }).catch((e) => ({ state: "failed", note: say(e) }))]);
          for (const [x, r] of all) { Object.assign(report.items[x.external_id], { recording: r.state, note: r.note }); if (["failed", "refused"].includes(r.state)) { bad++; console.log(`WRONG  ${x.external_id}: ${r.note}`); } else if (r.note) console.log(`note   ${x.external_id}: ${r.note}`); }
          const n = (s) => all.filter(([x, r]) => r.state === s && x.audio.length).length; console.log(`Recordings: ${n("attached")} items attached now, ${n("already")} had theirs, ${bad} to look at. Nothing was published.`);
        }
      } else console.log("Nothing was imported. Next: import");
    }
  } finally { await db.auth.signOut({ scope: "local" }).catch(() => {}); if (on("report")) writeFileSync(flag("report"), JSON.stringify(report, null, 1)); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(`STOP: ${say(e)}`); process.exit(1); });
