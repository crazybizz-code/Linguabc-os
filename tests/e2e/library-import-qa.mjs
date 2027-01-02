// scripts/library-import.mjs as it will run on production, on the local stack only (tests/e2e/local-stack.sh; no app needed):
// the guards, all kinds of material with their files, cut connections and killed runs, doing it twice, review before publishing,
// and the way back with everything else in the Library untouched. The tool believes it is on production (pretend-hosted.mjs).
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/library-import-qa.mjs
// It empties the Library of the local stack first. The files are made up (tests/ts/fixtures).
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { digestOf, seal, sha } from "../../scripts/library-guard.mjs";
import { readPackages } from "../../scripts/library-import.mjs";
import { article, general, listening, podcast, reading, setFile, SET_KINDS } from "../ts/fixtures/library.mjs";
import { makePackage, png, quiet } from "../ts/fixtures/library-package.mjs";

const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, ROOT = fileURLToPath(new URL("../../", import.meta.url)), HOST = "https://qycffcuuavtlojkxrkiz.supabase.co";
if (!/^http:\/\/127\.0\.0\.1:54321$/.test(API)) { console.error("the local stack only"); process.exit(2); }
const sql = (q) => execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const TMP = mkdtempSync(join(tmpdir(), "library-import-qa-")), RUNS = join(TMP, "runs"), NET = join(TMP, "net"), REPO = join(TMP, "repo"), PASS = `Qa-${crypto.randomUUID()}`, ID = String(Date.now()).slice(-6);
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
let bad = 0, n = 0; const must = (ok, what) => { if (!ok) throw new Error(what); };
async function step(name, fn) { n++; const t = Date.now(); try { await fn(); console.log(`PASS  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 900)}`); } }

// ---------------------------------------------------------------- a clean, committed checkout of the tool, people, an empty Library
mkdirSync(REPO); for (const d of ["scripts", "src", "package.json", "package-lock.json"]) cpSync(join(ROOT, d), join(REPO, d), { recursive: true }); symlinkSync(join(ROOT, "node_modules"), join(REPO, "node_modules")); writeFileSync(join(REPO, ".gitignore"), "node_modules\n");
const git = (...a) => execFileSync("git", ["-C", REPO, "-c", "user.name=qa", "-c", "user.email=qa@linguabc.test", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" }).trim(); git("init", "-q"); git("add", "-A"); git("commit", "-qm", "the approved tool"); const COMMIT = git("rev-parse", "HEAD");
const person = async (who) => { const { data, error } = await service.auth.admin.createUser({ email: `qa.imp.${ID}.${who}@linguabc.test`, password: PASS, email_confirm: true }); if (error) throw error; return data.user.id; }, jamy = await person("jamy"); await person("nobody");
for (const [bucket, dir] of [["library-audio", "sets"], ["library-files", "library"], ["library-podcasts", "podcasts"]]) { const { data } = await service.storage.from(bucket).list(dir, { limit: 1000 }); if (data?.length) await service.storage.from(bucket).remove(data.map((f) => `${dir}/${f.name}`)); }
for (const t of (await service.storage.from("library-audio").list("tests", { limit: 1000 })).data ?? []) { const { data } = await service.storage.from("library-audio").list(`tests/${t.name}`); await service.storage.from("library-audio").remove(data.map((f) => `tests/${t.name}/${f.name}`)); }
sql(`truncate library_items, library_tests, library_sets, library_imports, library_import_batches, library_events cascade; insert into platform_admins (user_id) values ('${jamy}')`);
const api = createClient(API, KEY, { auth: { persistSession: false } }); await api.auth.signInWithPassword({ email: `qa.imp.${ID}.jamy@linguabc.test`, password: PASS }); const rpc = async (f, a) => { const { data, error } = await api.rpc(f, a); if (error) throw new Error(error.message); return data; };

// ---------------------------------------------------------------- packages
const pic = { file: "plan.png", alt: "A made-up plan with three doors." };
const files = (p) => { const k = Number(p), all = SET_KINDS.map((m) => setFile(m, "B1", p)), by = (m) => all.find((f) => f.material === m); by("listening_section").recording = `section-b1-0${p}.mp3`; by("mixed_set").files = [{ file: "form.pdf", name: "QA form" }]; by("grammar_set").questions[0].image = pic;
  return [all, { [`section-b1-0${p}.mp3`]: quiet(400 + k), "plan.png": png(640, 480, k), "form.pdf": Buffer.from(`%PDF-1.4\n% made up ${k}\n%%EOF\n`) }]; };
const folder = (list, own) => { const d = mkdtempSync(join(TMP, "folder-")); mkdirSync(join(d, "launch-1")); writeFileSync(join(d, "launch-1/launch-1.json"), JSON.stringify(list)); for (const [f, b] of Object.entries(own)) writeFileSync(join(d, "launch-1", f), b); seal(d); return d; };
let salt = 0; const sound = (_, __, k) => quiet(k + 1000 * salt);
const whole = (p, x) => { salt++; return [makePackage([article(p, "B1", `a${x}`), podcast(p, "A2", `p${x}`), podcast(String(+p + 1), "A2", `q${x}`), reading(p, `r${x}`), general(String(+p + 1), `g${x}`), listening(p, `l${x}`)], { sound }), folder(...files(p))]; };
const OLD = whole("11", "oa"), NEW = whole("21", "na"), numberOf = async (d) => digestOf((await readPackages(d)).items), [oldNo, newNo] = [await numberOf(OLD), await numberOf(NEW)], COUNT = 13, FILES = 9;

// ---------------------------------------------------------------- running it
const approved = (digest, x) => ({ LIBRARY_APPROVED: "QA founder, 2 January 2027", LIBRARY_DIGEST: digest, TOOL_COMMIT: COMMIT, BACKUP_VERIFIED: `QA, today, ${"a".repeat(64)}`, BACKUP_AT: new Date().toISOString().replace(/[-:]|\.\d+/g, ""), ...x });
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SUPABASE|^(LIBRARY|BACKUP|PRETEND)_|^FAULT$|PROXY$/i.test(k)));
const run = (cmd, what, { digest, typed = "", env = {}, fault = "", who = "jamy", more = [] } = {}) => new Promise((ok) => {
  const p = spawn(process.execPath, ["--no-warnings", "--import", join(ROOT, "tests/e2e/pretend-hosted.mjs"), "scripts/library-import.mjs", cmd, "--production", ...more, ...what], { cwd: REPO, env: { ...clean, NEXT_PUBLIC_SUPABASE_URL: HOST, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_pretend", PRETEND_HOST: HOST, PRETEND_LOCAL: API, PRETEND_LOG: NET, FAULT: fault, LIBRARY_RUNS: RUNS, LIBRARY_EMAIL: `qa.imp.${ID}.${who}@linguabc.test`, LIBRARY_PASSWORD: PASS, ...approved(digest), ...env } });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); p.stdin.on("error", () => {}); p.stdin.end(`${typed}\n`); p.on("close", (code, signal) => ok({ code: signal ?? code, out }));
});
const word = (d, k = COUNT) => `PRODUCTION ${k} ${d.slice(0, 8)}`, logOf = (d) => join(RUNS, `production-${d.slice(0, 16)}.jsonl`), good = (r, re) => must(r.code === 0 && re.test(r.out), `exit ${r.code}: ${r.out}`), no = (r, re) => must(r.code !== 0 && re.test(r.out), `exit ${r.code}: ${r.out}`);
const bring = (o) => run("import", NEW, { digest: newNo, typed: word(newNo), ...o }), back = async (k = COUNT, o = {}) => run("undo", [logOf(newNo)], { digest: newNo, typed: `PRODUCTION UNDO ${k} ${newNo.slice(0, 8)}`, ...o });
/** Every row of the Library and every stored file, as one number; not the history of checks and events, which only grows. */
const state = () => sha(sql(`select jsonb_agg(x order by x::text) from (select to_jsonb(t) x from library_items t union all select to_jsonb(t) from library_tests t union all select to_jsonb(t) from library_sets t union all select to_jsonb(t) from library_answer_keys t union all select to_jsonb(t) from library_test_keys t
  union all select to_jsonb(t) from library_set_keys t union all select to_jsonb(t) from library_imports t union all select jsonb_build_array(bucket_id, name, id, updated_at, metadata->>'size') from storage.objects where bucket_id like 'library-%') y`));
const rows = () => sql("select (select count(*) from library_items) + (select count(*) from library_tests) + (select count(*) from library_sets) || ' ' || (select count(*) from storage.objects where bucket_id like 'library-%')");

// -------------------------------------------------------- what is there before: published, reviewed, drafts
await step("the Library before: one import, five items reviewed, three of them published, a podcast written by hand", async () => {
  good(await run("plan", OLD, { digest: oldNo }), /13 create, 0 update/); good(await run("import", OLD, { digest: oldNo, typed: word(oldNo) }), /Nothing was published/);
  for (const e of ["article-b1-11", "podcast-a2-11", "section-b1-011", "grammar-b1-011", "listening-mock-11"]) { const s = await rpc("library_review_state", { p_external_id: e }); must(!s.problem, `${e}: ${s.problem}`); await rpc("review_library_import", { p_external_id: e, p_fingerprint: s.fingerprint }); }
  await rpc("set_library_article_status", { p_id: "jamy-article-b1-11", p_status: "published" }); await rpc("set_library_podcast_status", { p_id: "jamy-podcast-a2-11", p_status: "published" }); await rpc("set_library_set_status", { p_id: sql("select set_id from library_imports where external_id = 'section-b1-011'"), p_status: "published" });
  sql(`insert into library_items (id, kind, title, skill, status, created_by) values ('qa-by-hand', 'podcast', 'QA written by hand', 'listening', 'draft', '${jamy}')`);
});
const BEFORE = state(), HAD = rows(); console.log(`      before: ${HAD} (items, files)`);
if (bad) { console.log("the rest needs this"); process.exit(1); }

await step("production without the whole approval: refused before anything is sent", async () => {
  rmSync(NET, { force: true });
  no(await run("import", NEW, { digest: newNo, env: { LIBRARY_APPROVED: "" } }), /LIBRARY_APPROVED/); no(await run("import", NEW, { digest: oldNo }), /not the files that were approved/); no(await run("import", NEW, { digest: newNo, env: { TOOL_COMMIT: "0".repeat(40) } }), /TOOL_COMMIT/);
  no(await run("import", NEW, { digest: newNo, env: { BACKUP_AT: "20270101T000000Z" } }), /not older than 6 hours/); no(await bring(), /run plan --production/); must(!existsSync(NET), "something was sent");
  writeFileSync(join(REPO, "scripts/x.mjs"), ""); no(await run("plan", NEW, { digest: newNo }), /uncommitted changes/); rmSync(join(REPO, "scripts/x.mjs"));
});
await step("another project behind the address, another person: refused, nothing stored", async () => {
  no(await run("plan", NEW, { digest: newNo, env: { PRETEND_ISS: "https://lgpxwpbaygwlaakajofb.supabase.co/auth/v1" } }), /the server that answered is https:\/\/lgpx/); no(await run("plan", NEW, { digest: newNo, who: "nobody" }), /not a Jamy platform admin/); must(state() === BEFORE, "the Library changed");
});
await step("an account with an authenticator app: a wrong code is refused, the right one goes on", async () => {
  sql(`insert into platform_admins (user_id) values ('${await person("app")}')`); const own = createClient(API, KEY, { auth: { persistSession: false } }); await own.auth.signInWithPassword({ email: `qa.imp.${ID}.app@linguabc.test`, password: PASS }); const { data: f, error } = await own.auth.mfa.enroll({ factorType: "totp" }); if (error) throw error;
  const code = (at = Date.now()) => { const key = Buffer.from([...f.totp.secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("").match(/.{8}/g).map((b) => parseInt(b, 2))), t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(at / 30000))); const h = createHmac("sha1", key).update(t).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); };
  const v = await own.auth.mfa.challengeAndVerify({ factorId: f.id, code: code() }); if (v.error) throw v.error;
  no(await run("plan", NEW, { digest: newNo, who: "app", typed: "000000" }), /The code: /); good(await run("plan", NEW, { digest: newNo, who: "app", typed: code(Date.now() + 30000) }), /13 create/); must(state() === BEFORE, "the Library changed");
});
await step("the plan stores no item and no file; the import wants the typed line", async () => {
  good(await run("plan", NEW, { digest: newNo }), /13 create, 0 update, 0 unchanged, 0 refused/); no(await bring({ typed: "PRODUCTION" }), /Nothing was changed/); no(await bring({ typed: "yes" }), /Nothing was changed/); must(state() === BEFORE, "the Library changed");
});
// -------------------------------------------------------------- broken runs: each is finished by the same command and then taken back
const complete = async (what) => { good(await run("verify", NEW, { digest: newNo }), /13 of 13 are as in the packages; 9 files compared byte for byte; 13 draft; 0 reviewed; not ready to publish: none/); must(rows() === HAD.split(" ").map((x, i) => +x + [COUNT, FILES][i]).join(" "), `${what}: ${rows()}`); };
const broken = async (fault, first, second = /Nothing was published/) => { const r = await bring({ fault }); must(first(r), `exit ${r.code}: ${r.out}`); const half = rows(); good(await bring(), second); await complete(fault); const u = await back(); good(u, /Removed: 13 drafts, 9 files\. 0 files stay/); must(/Everything else in the Library is as it was/.test(u.out), u.out); must(state() === BEFORE, `not as before after ${fault}`); return half; };
const killed = (r) => r.code === "SIGKILL", went = (r) => r.code === 0;
for (const [name, fault, first] of [["killed in the middle of an upload", "kill-upload:2", killed], ["an upload cut off in the middle: sent again by itself", "cut-upload:3", went], ["an upload whose answer was lost", "lose-upload-answer:4", went], ["no connection from the third upload on", "down:3", (r) => r.code === 1],
  ["killed right after a batch was stored", "kill-batch-after:3", killed], ["a batch whose answer was lost: not stored twice", "lose-batch-answer:2", went], ["killed while recordings were being attached", "kill-save-after:1", killed]])
  await step(`${name}; finished, compared, taken back without a trace`, async () => { const half = await broken(fault, first); console.log(`      after the break: ${half}`); });

await step("again: nothing new, nothing changed; two at the same time: one set of items", async () => {
  const both = await Promise.all([bring(), bring()]); must(both.some((r) => r.code === 0), both.map((r) => r.out).join()); good(await bring(), /0 create, 0 update, 13 unchanged, 0 refused/); await complete("twice"); const s = state(); good(await bring(), /0 items attached now, 3 had theirs/); must(state() === s, "a repeated import changed something");
  must(sql("select count(*) - count(distinct external_id) from library_imports") === "0" && sql("select count(*) - count(distinct (bucket_id, name)) from storage.objects where bucket_id like 'library-%'") === "0", "doubled"); must(sql("select count(*) from library_imports where imported_by is distinct from '" + jamy + "'") === "0", "by somebody else");
});
await step("the same text or title under another number is refused", async () => {
  const x = { ...article("21", "B1", "ana"), external_id: "article-b1-77" }, d = [makePackage([x])], k = await numberOf(d), s = state(); no(await run("plan", d, { digest: k }), /The same content was imported as article-b1-21/); must(state() === s, "stored");
  const y = { ...article("78", "B1", "zz"), title: article("21", "B1", "ana").title }, e = [makePackage([y])]; no(await run("plan", e, { digest: await numberOf(e) }), /already has this title/);
});
await step("review stays with a person: nothing can be published before it, nor after a change", async () => {
  const set = (e) => sql(`select set_id from library_imports where external_id = '${e}'`), refuse = async (f, a, re) => { try { await rpc(f, a); } catch (e) { must(re.test(e.message), e.message); return; } throw new Error(`${f} went through`); };
  await refuse("set_library_article_status", { p_id: "jamy-article-b1-21", p_status: "published" }, /Review this item/); await refuse("set_library_podcast_status", { p_id: "jamy-podcast-a2-21", p_status: "published" }, /Review this item/); await refuse("set_library_set_status", { p_id: set("section-b1-021"), p_status: "published" }, /Review this item/);
  await refuse("set_library_test_status", { p_id: sql("select test_id from library_imports where external_id = 'listening-mock-21'"), p_status: "published" }, /Review this item/); must(sql("select count(*) from library_imports where external_id ~ '-0?2[12]$' and reviewed_at is not null") === "0", "reviewed by the tool");
  const s = await rpc("library_review_state", { p_external_id: "podcast-a2-21" }); await rpc("review_library_import", { p_external_id: "podcast-a2-21", p_fingerprint: s.fingerprint }); await rpc("set_library_podcast_status", { p_id: "jamy-podcast-a2-21", p_status: "published" });
});
await step("recordings of tests and sets, pictures and documents are private; a draft is not shown to anybody else", async () => {
  const anon = createClient(API, KEY, { auth: { persistSession: false } }); for (const o of JSON.parse(sql("select json_agg(json_build_array(bucket_id, name)) from storage.objects where bucket_id in ('library-audio', 'library-files')"))) { must((await anon.storage.from(o[0]).download(o[1])).error, `${o} is open`); must((await fetch(`${API}/storage/v1/object/public/${o[0]}/${o[1]}`)).status >= 400, `${o} is public`); }
  const out = createClient(API, KEY, { auth: { persistSession: false } }); await out.auth.signInWithPassword({ email: `qa.imp.${ID}.nobody@linguabc.test`, password: PASS }); for (const t of ["library_items", "library_tests", "library_sets", "library_answer_keys", "library_test_keys", "library_set_keys", "library_imports"]) for (const c of [anon, out]) must(!(await c.from(t).select("*")).data?.length, `${t} can be read`);
});
await step("an undo leaves what people touched: published, reviewed, edited, recorded by hand", async () => {
  const s = await rpc("library_review_state", { p_external_id: "vocabulary-b1-021" }); await rpc("review_library_import", { p_external_id: "vocabulary-b1-021", p_fingerprint: s.fingerprint }); sql("update library_items set title = 'QA a better title' where id = 'jamy-article-b1-21'"); sql("update library_items set audio_path = 'podcasts/00000000-0000-4000-8000-000000000009.mp3' where id = 'jamy-podcast-a2-22'");
  await rpc("set_library_podcast_status", { p_id: "jamy-podcast-a2-21", p_status: "draft" });
  no(await back(9, { typed: "no" }), /Nothing was changed/); const r = await back(9); good(r, /Removed: 9 drafts/); for (const re of [/article-b1-21: it was edited/, /podcast-a2-21: (a person has reviewed it|it was published before)/, /podcast-a2-22: it has a recording this import did not bring/, /vocabulary-b1-021: a person has reviewed it/, /Everything else in the Library is as it was/]) must(re.test(r.out), `${re}: ${r.out}`);
  must(sql("select string_agg(external_id, ' ' order by external_id) from library_imports where external_id ~ '-0?2[12]$'") === "article-b1-21 podcast-a2-21 podcast-a2-22 vocabulary-b1-021", "others are left"); must(sql("select count(*) from storage.objects o join library_items i on i.audio_path = o.name where i.id = 'jamy-podcast-a2-21'") === "1", "a recording in use is gone");
  sql("delete from library_items where id ~ '-2[12]$'; delete from library_sets where id in (select set_id from library_imports where external_id = 'vocabulary-b1-021')");
});
await step("an undo that was killed goes on where it stopped", async () => {
  good(await bring(), /Imported: 13 create/); const r = await back(13, { fault: "kill-delete-after:4" }); must(killed(r), r.out); good(await back(9), /Removed: 9 drafts/); must(sql("select count(*) from library_imports where external_id ~ '-0?2[12]$'") === "0", "drafts are left"); must(state() === BEFORE, "not as before");
});
await step("similar texts in different batches: found before anything is stored, and every pair needs its own answer", async () => {
  const LONG = (k) => Array.from({ length: 24 }, (_, i) => `harbour${k}x${i}`).join(" "), w = (i) => ({ ...setFile("writing_task", "A1", String(i).padStart(2, "0")), external_id: `writing-a1-${700 + i}` }), fs = Array.from({ length: 30 }, (_, i) => w(i + 1)); fs[0].prompt = `Write to a friend. ${LONG(1)}.`; fs[27].prompt = `Tell your teacher. ${LONG(1)}.`; fs[1].prompt = `Write to your aunt. ${LONG(2)}.`; fs[28].prompt = `Tell your uncle. ${LONG(2)}.`;
  const d = [folder(fs, {})], k = await numberOf(d), csv = join(TMP, "similar.csv"), list = ["--similar", csv], go = (cmd, more) => run(cmd, d, { digest: k, typed: word(k, 30), more }), sent = () => readFileSync(NET, "utf8").split("\n").filter((l) => /^(batch|upload)/.test(l)).length, had = sent();
  no(await go("plan", []), /Similar texts: 2 pairs, 2 open[^]*Nothing was imported/); no(await go("import", []), /run plan --production/); no(await go("plan", ["--accept-similar"]), /there is no --accept-similar/); no(await go("plan", list), /2 written into/);
  const fill = (n) => { let i = 0; writeFileSync(csv, readFileSync(csv, "utf8").replace(/"","",""(?=\r\n)/g, (m) => (i++ < n ? '"different","Reader, 2 January","made-up test texts"' : m))); }; fill(1); no(await go("plan", list), /2 pairs, 1 open/); fill(1); good(await go("plan", list), /2 pairs, 0 open[^]*30 create/);
  no(await go("import", []), /2 open[^]*Nothing was imported/); must(sent() === had && state() === BEFORE, "something was stored"); good(await go("import", list), /Imported: 30 create/); must(JSON.parse(readFileSync(logOf(k), "utf8").split("\n").findLast((l) => l.includes('"import"'))).similar.length === 2, "the log does not say who answered");
  const e = [folder([{ ...w(40), prompt: `Ask a shop. ${LONG(1)}.` }], {})], ek = await numberOf(e); no(await run("plan", e, { digest: ek }), /(?=[^]*writing-a1-740 and writing-a1-701)(?=[^]*writing-a1-740 and writing-a1-728)[^]*2 pairs, 2 open/);
  good(await run("undo", [logOf(k)], { digest: k, typed: `PRODUCTION UNDO 30 ${k.slice(0, 8)}` }), /Removed: 30 drafts/); must(state() === BEFORE, "not as before");
});
await step("a correction of a draft that is there: only with --update, and an undo leaves it", async () => {
  const f = { ...article("12", "B1", "up"), external_id: "article-b1-12" }, one = [makePackage([f])], k1 = await numberOf(one); good(await run("plan", one, { digest: k1 }), /1 create/); good(await run("import", one, { digest: k1, typed: word(k1, 1) }), /Imported: 1 create/);
  const two = [makePackage([{ ...f, revision: 2, description: "A made-up article, corrected once." }])], k2 = await numberOf(two); no(await run("plan", two, { digest: k2 }), /would change drafts that are there already: article-b1-12/); good(await run("plan", two, { digest: k2, more: ["--update"] }), /1 update/); good(await run("import", two, { digest: k2, typed: word(k2, 1), more: ["--update"] }), /Imported: 0 create, 1 update/);
  for (const [k, re] of [[k2, /was there before and was corrected/], [k1, /was not made by this import, or was imported again/]]) good(await run("undo", [logOf(k)], { digest: k, typed: `PRODUCTION UNDO 0 ${k.slice(0, 8)}` }), re); must(sql("select revision from library_imports where external_id = 'article-b1-12'") === "2", "the correction is gone"); sql("delete from library_items where id = 'jamy-article-b1-12'"); must(state() === BEFORE, "not as before");
});
await step("the logs hold no text, title, key, address or password; the checkout holds nothing new", async () => {
  const all = readdirSync(RUNS).map((f) => { must((statSync(join(RUNS, f)).mode & 0o077) === 0, `${f} can be read by others`); return readFileSync(join(RUNS, f), "utf8"); }).join("\n"); must(all.length > 1000, "no logs"); for (const w of ["QA ", "made-up", PASS, "linguabc.test", "answer", "sb_publishable"]) must(!all.replaceAll(/"(approved|backup)":"[^"]*"/g, "").includes(w), `a log has "${w}"`);
  must(git("status", "--porcelain") === "", git("status", "--porcelain")); must(!readFileSync(NET, "utf8").includes("FOREIGN"), "another address was asked for");
});
rmSync(TMP, { recursive: true, force: true }); for (const d of [OLD[0], NEW[0]]) rmSync(d, { recursive: true, force: true });
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
