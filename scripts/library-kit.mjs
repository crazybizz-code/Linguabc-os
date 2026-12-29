// The Jamy Library kit for authors. Free and offline: nothing is sent anywhere.
//
//   node --no-warnings scripts/library-kit.mjs write [folder]     default: jamy-library-kit, which git ignores
//   node --no-warnings scripts/library-kit.mjs check <file or folder>
//
// write: schemas/*.schema.json (JSON Schema, for an editor or an AI tool), examples/*.json with their files, and the guide.
// check: reads every .json with the importer's own code, together with the pictures, documents and recordings beside it. A schema
//        cannot say everything (that every question has an answer, for example); this can. It writes nothing. Exit 1: something to correct.
// To pack many files for the importer and to find copies between them: scripts/library-batches.mjs.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { libraryFile, readLibraryFile } from "../src/lib/library/import.ts";
import { prepareFile } from "../src/lib/library/files.ts";
import { SETS } from "../src/lib/library/sets.ts";
import { EXAMPLES } from "../tests/ts/fixtures/library-examples.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), PICTURES = join(ROOT, "tests/ts/fixtures/library-files");
const MEDIA = /\.(png|jpe?g|webp|pdf|docx|mp3|m4a|wav)$/i;
export const walk = (p, skip) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => !f.startsWith(".")).flatMap((f) => (join(p, f) === skip ? [] : walk(join(p, f), skip))) : [p]);

/** Every picture, document and recording below a folder: where the importer would put it, and what is wrong. */
export async function mediaOf(paths) {
  const files = {}, from = {}, problems = [];
  for (const p of paths.filter((x) => MEDIA.test(x))) {
    const name = basename(p); if (from[name]) { problems.push(`${name}: two files have this name; give each its own`); continue; }
    from[name] = p; const r = await prepareFile(name, new Uint8Array(readFileSync(p)));
    if (r.error) problems.push(`${name}: ${r.error}`); else files[name] = { path: r.path, ...(r.w && { w: r.w, h: r.h }) };
  }
  return { files, from, problems };
}
/** Half a second of silence: the examples show where a recording goes, not a recording. */
const silence = () => { const n = 8000, b = Buffer.alloc(44 + n); b.write("RIFF"); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40); return b; };

export function schemas() {
  const all = { ...SETS }; const add = (s) => { for (const o of s.options) if (o.options) add(o); else all[o.shape.material.value + (o.shape.material.value === "reading_test" ? `_${o.shape.course.value.replace("ielts_", "")}` : "")] = o; }; add(libraryFile);
  return Object.fromEntries(Object.entries(all).map(([k, s]) => [k, { title: `Jamy Library: ${k}`, ...z.toJSONSchema(s, { io: "input", unrepresentable: "any" }) }]));
}

export async function check(path) {
  const paths = walk(path).sort(), here = statSync(path).isDirectory() ? paths : walk(dirname(path)).filter((p) => dirname(p) === dirname(path) && MEDIA.test(p)).concat(path);
  const { files, problems } = await mediaOf(here), out = [], used = new Set();
  for (const p of paths.filter((x) => /\.json$/i.test(x) && !/\.schema\.json$/.test(x))) {
    const text = readFileSync(p, "utf8"), name = statSync(path).isDirectory() ? relative(path, p) : basename(p);
    let list; try { const raw = JSON.parse(text.replace(/^\uFEFF/, "")); list = Array.isArray(raw) ? raw : [raw]; } catch { list = null; }
    for (const [i, x] of (list ?? [null]).entries()) { const [c] = readLibraryFile(list?.length > 1 ? `${name} #${i + 1}` : name, list ? JSON.stringify(x) : text, files); (c.files ?? []).forEach((f) => used.add(f)); out.push(c); }
  }
  // one file: only what it names is its business
  const mine = (m) => statSync(path).isDirectory() || used.has(m.split(":")[0]);
  return { items: out, problems: problems.filter(mine), unused: statSync(path).isDirectory() ? Object.keys(files).filter((f) => !used.has(f)) : [] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, where] = process.argv.slice(2);
  if (cmd === "write") {
    const out = resolve(where ?? "jamy-library-kit");
    if (existsSync(out) && readdirSync(out).length) { console.error(`${out} is not empty: remove it yourself, or give another folder`); process.exit(2); }
    for (const d of ["schemas", "examples"]) mkdirSync(join(out, d), { recursive: true });
    const s = schemas(); for (const [k, v] of Object.entries(s)) writeFileSync(join(out, "schemas", `${k}.schema.json`), JSON.stringify(v, null, 2) + "\n");
    for (const [k, v] of Object.entries(EXAMPLES)) writeFileSync(join(out, "examples", `${k}.json`), JSON.stringify(v, null, 2) + "\n");
    for (const f of readdirSync(PICTURES)) copyFileSync(join(PICTURES, f), join(out, "examples", f));
    for (const f of ["old-bicycle.wav", "running-club.wav"]) writeFileSync(join(out, "examples", f), silence());
    copyFileSync(join(ROOT, "docs/LIBRARY-AUTHORS.md"), join(out, "LIBRARY-AUTHORS.md"));
    console.log(`${Object.keys(s).length} schemas and ${Object.keys(EXAMPLES).length} examples written to ${out}`);
  } else if (cmd === "check" && where && existsSync(where)) {
    const { items, problems, unused } = await check(resolve(where)), bad = items.filter((x) => x.errors.length);
    for (const x of items) if (x.errors.length || x.warnings.length) console.log([`${x.errors.length ? "WRONG" : "look "}  ${x.file}${x.external_id ? ` (${x.external_id})` : ""}`, ...x.errors.map((e) => `  - ${e}`), ...x.warnings.map((w) => `  ? ${w}`)].join("\n"));
    for (const p of problems) console.log(`WRONG  ${p}`); if (unused.length) console.log(`look   not named by any file: ${unused.join(", ")}`);
    console.log(`${items.length} items: ${items.length - bad.length} correct, ${bad.length} to correct${problems.length ? `; ${problems.length} files to correct` : ""}`); process.exit(!items.length || bad.length || problems.length ? 1 : 0);
  } else { console.error("write [folder] | check <file or folder>"); process.exit(2); }
}
