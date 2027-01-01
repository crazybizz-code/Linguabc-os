// What stands between a Library package and a real database (scripts/library-import.mjs): which project this is,
// who allowed it, whether the files are the ones that were allowed, and a log that an undo can go by.
// Nothing here talks to a database, except `issuer`, which only looks at the session that was given.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING = "lgpxwpbaygwlaakajofb", PRODUCTION = "qycffcuuavtlojkxrkiz", SUMS = "SHA256SUMS", HOURS = 3600_000;
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/, ROOT = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
export const sha = (b) => createHash("sha256").update(b).digest("hex");

// ------------------------------------------------------------------ which project
/** Exactly one of three addresses; anything else, a longer or an http one too, is refused. */
export const targetOf = (api) => (api === `https://${PRODUCTION}.supabase.co` ? "production" : api === `https://${STAGING}.supabase.co` ? "staging" : LOCAL.test(api) ? "local" : null);
const claims = (jwt) => { try { return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")); } catch { return null; } };
/** What is wrong with the key, or null. Only a publishable key, and an old one (a JWT) only of this project. */
export function keyProblem(key, target) {
  if (!key || /^sb_secret_/.test(key)) return "give the PUBLISHABLE key in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";
  const c = claims(key); if (!c) return target === "local" || /^sb_publishable_/.test(key) ? null : "this is not a publishable key";
  if (c.role !== "anon") return "give the PUBLISHABLE key: this one goes around the rules of the database";
  const ref = { production: PRODUCTION, staging: STAGING }[target]; return ref && c.ref !== ref ? "this key belongs to another project than the address" : null;
}
/** The project says itself who it is: the session it gave names the server that signed it. */
export function issuerProblem(token, api, target) {
  if (target === "local") return null; const iss = claims(token ?? "")?.iss;
  return iss === `${api}/auth/v1` ? null : `the server that answered is ${iss ?? "unknown"}, not ${api}`;
}

// ------------------------------------------------------------------ who allowed it
/** The checkout this tool runs from. */
export function checkout(root = ROOT) {
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { return { head: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain", "--", "scripts", "src", "package.json", "package-lock.json") !== "" }; } catch { return { head: null, dirty: true }; }
}
/** What is missing before `cmd` may touch production. Empty: it may go on to the next question. */
export function approvalProblems(cmd, env, { digest, head, dirty, now = Date.now() }) {
  const out = [], say = (ok, what) => { if (!ok) out.push(what); };
  say(/\S.*,.*\d/.test(env.LIBRARY_APPROVED ?? ""), 'LIBRARY_APPROVED="who, when": the written approval of this import');
  say(/^[0-9a-f]{64}$/.test(env.LIBRARY_DIGEST ?? ""), "LIBRARY_DIGEST: the package number that was approved (check prints it)");
  if (env.LIBRARY_DIGEST) say(env.LIBRARY_DIGEST === digest, "these are not the files that were approved: LIBRARY_DIGEST is another one");
  say(/^[0-9a-f]{40}$/.test(env.TOOL_COMMIT ?? "") && env.TOOL_COMMIT === head, "TOOL_COMMIT: the full commit of this tool that was approved, and this checkout has to be exactly it");
  say(!dirty, "there are uncommitted changes in this checkout"); say(env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NODE_TLS_REJECT_UNAUTHORIZED=0 switches off the check of who answers");
  if (cmd === "import" || cmd === "undo") {
    say(/(^|[^0-9a-f])[0-9a-f]{64}([^0-9a-f]|$)/.test(env.BACKUP_VERIFIED ?? ""), 'BACKUP_VERIFIED="who, when, sha256": the backup, restored and checked');
    const [, y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(env.BACKUP_AT ?? "") ?? [], age = now - Date.UTC(+y, mo - 1, +d, +h, +mi, +s);
    say(age >= 0 && age <= 6 * HOURS, "BACKUP_AT: the time in the backup's name (20270102T180000Z), not older than 6 hours");
  }
  return out;
}
/** A successful plan for exactly these files, with this tool, in the last day. */
export const planned = (lines, { digest, head, now = Date.now() }) => lines.some((l) => l.kind === "plan" && l.ok && l.target === "production" && l.digest === digest && l.tool === head && now - Date.parse(l.t) <= 24 * HOURS && now >= Date.parse(l.t));

// ------------------------------------------------------------------ which files
export const walk = (d) => (existsSync(d) ? readdirSync(d).filter((f) => !f.startsWith(".") && f !== "__MACOSX").sort().flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)])) : []);
/** Writes SHA256SUMS for a folder. Never over an old one: sealing again would hide what changed on the way. */
export function seal(dir) {
  const at = join(resolve(dir), SUMS); if (existsSync(at)) throw new Error(`${SUMS} is there already. It is the proof that nothing changed; remove it only where the files were made`);
  const files = walk(resolve(dir)); if (!files.length) throw new Error("there are no files in this folder");
  writeFileSync(at, files.map((f) => `${sha(readFileSync(f))}  ${relative(resolve(dir), f).split(sep).join("/")}\n`).join("")); return files.length;
}
/** Compares a folder with the SHA256SUMS in it or in a folder above it. Returns what is wrong. */
export function sumsProblems(dir) {
  let root = resolve(dir); for (let i = 0; i < 3 && !existsSync(join(root, SUMS)); i++) root = dirname(root);
  if (!existsSync(join(root, SUMS))) return [`${basename(dir)}: no manifest.json with items and no ${SUMS}. Where the files were made: library-import.mjs seal <folder>`];
  const out = [], named = new Map(), here = relative(root, resolve(dir));
  for (const l of readFileSync(join(root, SUMS), "utf8").split(/\r?\n/).filter(Boolean)) { const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(l); if (!m || named.has(m[2])) return [`${SUMS}: a line that is not "checksum  file"`]; named.set(m[2], m[1]); }
  const inside = (p) => !here || p.startsWith(here.split(sep).join("/") + "/"), there = new Map(walk(resolve(dir)).filter((f) => basename(f) !== SUMS).map((f) => [relative(root, f).split(sep).join("/"), f]));
  for (const [p, h] of named) if (inside(p)) { if (!there.has(p)) out.push(`${p}: is in ${SUMS} but not in the folder`); else if (sha(readFileSync(there.get(p))) !== h) out.push(`${p}: is not the file ${SUMS} names (checksum)`); }
  for (const p of there.keys()) if (!named.has(p)) out.push(`${p}: is in the folder but not in ${SUMS}`);
  return out;
}
/** One number for everything that would be stored: texts, keys, files, and which recordings are held back. Folders and names of folders do not count. */
export const digestOf = (items) => sha(items.flatMap((x) => [`item ${x.external_id} ${sha(JSON.stringify(x.entry))}`, ...x.audio.map((a) => `sound ${a.name} ${a.sha}${a.held ? " held" : ""}`), ...x.files.map((f) => `file ${x.external_id} ${f.path} ${f.sha}`)]).sort().join("\n"));
/** A package inside this public repository has to be ignored by git. */
export function exposed(dir, root = ROOT) {
  const d = realpathSync(dir); if (d !== root && !d.startsWith(root + sep)) return false;
  try { return execFileSync("git", ["-C", root, "ls-files", "--cached", "--others", "--exclude-standard", "--", d], { encoding: "utf8" }).trim() !== ""; } catch { return true; }
}

// ------------------------------------------------------------------ what was done
/** The log of one package on one project: ids, paths and checksums, no text and no key. Outside the repository. Each line is written before the thing is done. */
export function openLog(target, digest, dir = process.env.LIBRARY_RUNS ?? join(homedir(), ".jamy-library-runs")) {
  mkdirSync(dir, { recursive: true, mode: 0o700 }); const real = realpathSync(dir); if (real === ROOT || real.startsWith(ROOT + sep)) throw new Error("LIBRARY_RUNS has to be a folder outside this public repository");
  const file = join(real, `${target}-${digest.slice(0, 16)}.jsonl`);
  // a line cut off when the machine went down: what it announces was not begun yet
  if (existsSync(file)) { const b = readFileSync(file); if (b.length && b.at(-1) !== 10) truncateSync(file, b.lastIndexOf(10) + 1); }
  return { file, lines: () => (existsSync(file) ? readLog(file) : []), add: (line) => { appendFileSync(file, `${JSON.stringify({ t: new Date().toISOString(), ...line })}\n`, { mode: 0o600, flush: true }); chmodSync(file, 0o600); } };
}
/** The last line may be half written: the machine was switched off. Any other broken line is a damaged log. */
export function readLog(file) {
  const rows = readFileSync(file, "utf8").split("\n").filter(Boolean);
  return rows.flatMap((l, i) => { try { return [JSON.parse(l)]; } catch { if (i === rows.length - 1) return []; throw new Error(`${basename(file)}: line ${i + 1} is damaged`); } });
}
