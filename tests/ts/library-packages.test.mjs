// scripts/library-import.mjs without a database: what a package must be, and where the tool may run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { batchesOf, mp3Seconds, readPackages, targetOf, uuidOf } from "../../scripts/library-import.mjs";
import { openPairs, readDecisions, similarPairs, writePairs } from "../../scripts/library-similar.mjs";
import { approvalProblems, digestOf, exposed, issuerProblem, keyProblem, openLog, planned, PRODUCTION, readLog, seal, sha } from "../../scripts/library-guard.mjs";
import { readLibraryFile } from "../../src/lib/library/import.ts";
import { prepareFile } from "../../src/lib/library/files.ts";
import { createHash } from "node:crypto";
import { article, listening, podcast, reading, setFile } from "./fixtures/library.mjs";
import { makePackage, png, quiet } from "./fixtures/library-package.mjs";
const ROOT = fileURLToPath(new URL("../../", import.meta.url)), PROD = `https://${PRODUCTION}.supabase.co`;

const set = () => [article("01", "B1", "pka"), podcast("01", "A2", "pkb"), podcast("02", "A2", "pkc"), reading("01", "pkd"), listening("01", "pke")];
const read = async (o, hold, files = set()) => { const dir = makePackage(files, o); try { return await readPackages([dir], hold); } finally { rmSync(dir, { recursive: true, force: true }); } };
const wrong = async (o, re, hold) => { const { problems } = await read(o, hold); assert.ok(problems.some((p) => re.test(p)), problems.join("\n") || "nothing was found"); };

test("a right package: every recording finds its podcast or its section", async () => {
  const { items, problems, notes } = await read({ missing: ["podcast-a2-02"] }); assert.deepEqual(problems, []); assert.match(notes.join(), /podcast-a2-02: no recording yet/);
  const by = Object.fromEntries(items.map((x) => [x.material + x.external_id.slice(-2), x]));
  assert.deepEqual(by.listening_test01.audio.map((a) => a.section), ["s1", "s2", "s3", "s4"]); assert.deepEqual(by.podcast01.audio.map((a) => a.section), [null]); assert.deepEqual(by.podcast02.missing, ["podcast-a2-02"]); assert.equal(by.article01.audio.length, 0);
});
test("what does not belong together is refused", async () => {
  await wrong({ change: (m, d) => writeFileSync(join(d, "audio", m.items[1].audio[0].name), quiet(900)) }, /podcast-a2-01: .*checksum/);
  await wrong({ change: (m, d) => writeFileSync(join(d, m.items[0].json_file), JSON.stringify({ ...article("01", "B1", "pka"), title: "Changed after packing" })) }, /article-b1-01: the JSON file is not the one/);
  await wrong({ change: (m) => { m.items[1].audio[0].script_sha256 = "0".repeat(64); } }, /another version of the script/);
  await wrong({ change: (m) => { m.items[4].audio[1].script_sha256 = createHash("sha256").update(listening("01", "pke").sections[1].script).digest("hex"); } }, /listening-mock-01-s2: the recording has no exam announcements/);
  await wrong({ change: (m) => { const [a, b] = m.items[4].audio; [a.section_id, b.section_id] = [b.section_id, a.section_id]; } }, /listening-mock-01-s1: the recording was made from another version/);
  await wrong({ change: (m) => { [m.items[1].audio, m.items[2].audio] = [m.items[2].audio, m.items[1].audio]; } }, /podcast-a2-02: the recording was made from another version/);
  await wrong({ sound: (n, s, k) => (n.startsWith("podcast") ? quiet(200) : quiet(k)) }, /podcast-a2-02: the same recording as podcast-a2-01/);
  await wrong({ sound: (n, s, k) => (n === "podcast-a2-01" ? quiet(k).subarray(0, -40) : quiet(k)) }, /cut off/);
  await wrong({ sound: (n, s, k) => (n === "podcast-a2-01" ? Buffer.from("<html>not a recording</html>") : quiet(k)) }, /not an MP3/);
  await wrong({ change: (m) => { m.items[1].audio[0].duration_seconds += 60; } }, /not as long/);
  await wrong({ change: (m) => { m.items[4].audio.pop(); } }, /listening-mock-01-s4: its recording is missing and the manifest does not say so/);
  await wrong({ change: (m) => { m.items[4].audio.pop(); } }, /not in the manifest/);
  await wrong({ change: (m, d) => writeFileSync(join(d, "audio/extra.mp3"), quiet(5)) }, /extra\.mp3: is in the package but not in the manifest/);
  await wrong({ change: (m) => { m.items[0].json_file = "../../../etc/passwd"; } }, /not in the package/);
  await wrong({ change: (m) => { m.items.push(m.items[0]); } }, /article-b1-01: also in/);
  await wrong({}, /on the hold list, but there is no such recording/, new Map([["podcast-z9-99", ""]]));
});
test("a recording on the hold list is known but not attached", async () => {
  const { items, problems } = await read({}, new Map([["listening-mock-01-s2", "strange words at the start"]])); assert.deepEqual(problems, []);
  assert.deepEqual(items.find((x) => x.material === "listening_test").audio.map((a) => a.held), [false, true, false, false]);
});
test("batches as the importer takes them", async () => {
  const { items } = await read({}, undefined, [...Array.from({ length: 27 }, (_, i) => article(String(i + 1).padStart(2, "0"), "B1", `n${i}q`)), ...Array.from({ length: 6 }, (_, i) => reading(`0${i + 1}`, `r${i}q`))]);
  assert.deepEqual(batchesOf(items).map((b) => [b.kind, b.items.length]), [["article", 25], ["article", 2], ["reading_test", 5], ["reading_test", 1]]);
});
test("the playing time and the stored name are those of the app", async () => {
  assert.equal(Math.round(mp3Seconds(quiet(1000))), 24); assert.equal(mp3Seconds(Buffer.concat([Buffer.from("ID3\x03\0\0\0\0\0\x05abcde", "latin1"), quiet(1000)])), mp3Seconds(quiet(1000)));
  const b = quiet(200), { createHash } = await import("node:crypto"), p = await prepareFile("a.mp3", new Uint8Array(b)); assert.equal(p.path, `sets/${uuidOf(createHash("sha256").update(b).digest("hex"))}.mp3`);
});
test("exactly three addresses, and only the key of that project", () => {
  assert.equal(targetOf(PROD), "production"); assert.equal(targetOf("https://lgpxwpbaygwlaakajofb.supabase.co"), "staging"); assert.equal(targetOf("http://127.0.0.1:54321"), "local");
  for (const u of [`${PROD}/`, `${PROD}.example.com`, PROD.replace("https", "http"), PROD.toUpperCase(), `https://example.com/?${PROD}`, "https://lgpxwpbaygwlaakajofb.supabase.co.example.com", "http://lgpxwpbaygwlaakajofb.supabase.co", "http://localhost.example.com:1", "https://example.com", ""]) assert.equal(targetOf(u), null, u);
  const jwt = (c) => `h.${Buffer.from(JSON.stringify(c)).toString("base64url")}.s`;
  assert.equal(keyProblem("sb_publishable_x", "production"), null); assert.equal(keyProblem(jwt({ role: "anon", ref: PRODUCTION }), "production"), null);
  assert.match(keyProblem(jwt({ role: "anon", ref: "lgpxwpbaygwlaakajofb" }), "production"), /another project/); assert.match(keyProblem(jwt({ role: "service_role", ref: PRODUCTION }), "production"), /PUBLISHABLE/);
  assert.match(keyProblem("sb_secret_x", "local"), /PUBLISHABLE/); assert.match(keyProblem("x", "production"), /not a publishable/); assert.match(keyProblem("", "local"), /PUBLISHABLE/);
  assert.equal(issuerProblem(jwt({ iss: `${PROD}/auth/v1` }), PROD, "production"), null); assert.match(issuerProblem(jwt({ iss: "https://lgpxwpbaygwlaakajofb.supabase.co/auth/v1" }), PROD, "production"), /not https:\/\/qycf/); assert.match(issuerProblem(undefined, PROD, "production"), /unknown/);
});
const H = "a".repeat(64), C = "b".repeat(40), NOW = Date.UTC(2027, 0, 2, 20), RIGHT = { LIBRARY_APPROVED: "Founder, 2 January 2027 19:00", LIBRARY_DIGEST: H, TOOL_COMMIT: C, BACKUP_VERIFIED: `CTO, 2 January, ${"c".repeat(64)}`, BACKUP_AT: "20270102T180000Z" };
test("production: every part of the approval is needed, and it is for these files and this tool", () => {
  const ask = (env = {}, cmd = "import", now = {}) => approvalProblems(cmd, { ...RIGHT, ...env }, { digest: H, head: C, dirty: false, now: NOW, ...now }); assert.deepEqual(ask(), []);
  for (const k of Object.keys(RIGHT)) assert.ok(ask({ [k]: undefined }).length, k);
  assert.match(ask({ LIBRARY_APPROVED: "yes" }).join(), /who, when/); assert.match(ask({ LIBRARY_DIGEST: "d".repeat(64) }).join(), /not the files that were approved/); assert.match(ask({ TOOL_COMMIT: "d".repeat(40) }).join(), /TOOL_COMMIT/); assert.match(ask({}, "import", { head: null }).join(), /TOOL_COMMIT/);
  assert.match(ask({}, "plan", { dirty: true }).join(), /uncommitted/); assert.match(ask({ BACKUP_VERIFIED: "CTO, checked" }).join(), /BACKUP_VERIFIED/); assert.match(ask({ NODE_TLS_REJECT_UNAUTHORIZED: "0" }).join(), /who answers/);
  for (const t of ["20270102T135959Z", "20270102T200001Z", "yesterday"]) assert.match(ask({ BACKUP_AT: t }).join(), /6 hours/, t);
  assert.deepEqual(ask({ BACKUP_AT: undefined, BACKUP_VERIFIED: undefined }, "plan"), []); assert.equal(ask({ BACKUP_AT: undefined, BACKUP_VERIFIED: undefined }, "undo").length, 2);
  const line = { kind: "plan", ok: true, target: "production", digest: H, tool: C, t: new Date(NOW - 3600e3).toISOString() }, is = (x = {}) => planned([{ ...line, ...x }], { digest: H, head: C, now: NOW });
  assert.ok(is()); for (const x of [{ ok: false }, { target: "staging" }, { digest: C }, { tool: H }, { t: new Date(NOW - 25 * 3600e3).toISOString() }, { t: new Date(NOW + 1e3).toISOString() }]) assert.ok(!is(x), JSON.stringify(x));
});
test("the command line stops before it signs in", () => {
  const dir = makePackage([article("01", "B1", "pka")]), runs = mkdtempSync(join(tmpdir(), "library-runs-")), go = (env, ...a) => { const r = spawnSync(process.execPath, ["--no-warnings", "scripts/library-import.mjs", ...a, dir], { cwd: ROOT, encoding: "utf8", env: { ...process.env, LIBRARY_EMAIL: "a", LIBRARY_PASSWORD: "b", LIBRARY_RUNS: runs, ...env } }); return r.stdout + r.stderr; };
  const prod = { NEXT_PUBLIC_SUPABASE_URL: PROD, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };
  try {
    assert.match(go(prod, "import"), /this is production: say --production/); assert.match(go(prod, "import", "--staging"), /STOP: this is/); assert.match(go(prod, "import", "--production"), /production needs[^]*LIBRARY_APPROVED[^]*LIBRARY_DIGEST[^]*TOOL_COMMIT[^]*BACKUP_VERIFIED[^]*BACKUP_AT/);
    assert.match(go({ ...prod, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_x" }, "import", "--production"), /PUBLISHABLE/); assert.match(go({ ...prod, NEXT_PUBLIC_SUPABASE_URL: `${PROD}.example.com` }, "import", "--production"), /must be exactly/);
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "https://lgpxwpbaygwlaakajofb.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }, "import"), /say --staging/);
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x" }, "import", "--production"), /this is not production/);
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x", LIBRARY_RUNS: join(ROOT, "tests") }, "plan"), /outside this public repository/); assert.match(go({}, "check", "--publish"), /there is no --publish/); assert.match(go({}, "check", "--accept-similar"), /there is no --accept-similar/);
    assert.deepEqual(readdirSync(runs), []);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(runs, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- sets, and folders without a manifest
const folder = (list, files = {}) => { const d = mkdtempSync(join(tmpdir(), "library-folder-")); mkdirSync(join(d, "launch-1")); writeFileSync(join(d, "launch-1/launch-1.json"), JSON.stringify(list)); for (const [n, b] of Object.entries(files)) writeFileSync(join(d, "launch-1", n), b); return d; };
const heard = (n = "31", file = "section-b1-031.mp3") => ({ ...setFile("listening_section", "B1", n), recording: file });
test("a folder of the importer page: sets with their files, podcasts and tests with recordings of their name", async () => {
  const pic = { ...setFile("writing_task", "B1", "32", "academic_1") }; delete pic.data; pic.image = { file: "plan.png", alt: "A made-up plan with three doors." };
  const d = folder([heard(), pic, podcast("03", "A2", "fpa"), listening("02", "fpb")], { "section-b1-031.mp3": quiet(300), "plan.png": png(640, 480), "podcast-a2-03.mp3": quiet(310), ...Object.fromEntries([1, 2, 3].map((i) => [`listening-mock-02-s${i}.mp3`, quiet(320 + i)])) });
  try {
    assert.match((await readPackages([d])).problems.join(), /no manifest\.json with items and no SHA256SUMS/); assert.equal(seal(d), 7); assert.throws(() => seal(d), /is there already/);
    const { items, problems, notes } = await readPackages([d]); assert.deepEqual(problems, []); const [s, w, p, l] = items;
    assert.match(s.entry.recording, /^sets\/[0-9a-f-]{36}\.mp3$/); assert.equal(s.files[0].path, s.entry.recording); assert.equal(s.files[0].bucket, "library-audio"); assert.match(w.entry.questions[0].image.path, /^library\/[0-9a-f-]{36}\.png$/); assert.equal(w.files[0].bucket, "library-files");
    assert.equal(p.audio.length, 1); assert.deepEqual(l.audio.map((a) => a.section), ["s1", "s2", "s3"]); assert.match(notes.join(), /listening-mock-02-s4: no recording yet/); assert.match(notes.join(), /Listen to it with the script/);
    assert.deepEqual((await readPackages([join(d, "launch-1")])).problems, []); const number = digestOf(items); assert.equal(digestOf((await readPackages([join(d, "launch-1")])).items), number); assert.notEqual(digestOf((await readPackages([d], new Map([["podcast-a2-03", ""]]))).items), number);
    writeFileSync(join(d, "launch-1/section-b1-031.mp3"), quiet(999)); assert.match((await readPackages([d])).problems.join(), /section-b1-031\.mp3: is not the file SHA256SUMS names/);
    rmSync(join(d, "launch-1/plan.png")); assert.match((await readPackages([d])).problems.join(), /plan\.png: is in SHA256SUMS but not in the folder/); writeFileSync(join(d, "launch-1/new.json"), "{}"); assert.match((await readPackages([d])).problems.join(), /new\.json: is in the folder but not in SHA256SUMS/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("a set's files: missing, cut off, used twice or by nobody", async () => {
  const bad = async (list, files, re) => { const d = folder(list, files); try { seal(d); const { problems } = await readPackages([d]); assert.ok(problems.some((p) => re.test(p)), problems.join("\n") || "nothing was found"); } finally { rmSync(d, { recursive: true, force: true }); } };
  await bad([heard()], {}, /section-b1-031\.mp3 is not in the package/); await bad([heard()], { "section-b1-031.mp3": quiet(300).subarray(0, -40) }, /cut off/); await bad([heard()], { "section-b1-031.mp3": Buffer.from("<html>") }, /section-b1-031/);
  await bad([heard(), heard("33", "other.mp3")], { "section-b1-031.mp3": quiet(300), "other.mp3": quiet(300) }, /the same recording as section-b1-031/); await bad([heard()], { "section-b1-031.mp3": quiet(300), "extra.mp3": quiet(301) }, /extra\.mp3: is in the package but no item uses it/);
  await bad([heard(), heard()], { "section-b1-031.mp3": quiet(300) }, /section-b1-031: also in/); await bad([{ ...heard(), recording: "../../x.mp3" }], {}, /section-b1-031/);
});
test("a manifest names the files of a set too", async () => {
  const f = heard(), make = (own) => { const d = makePackage([f], { change: (m, d) => { writeFileSync(join(d, "audio", f.recording), quiet(300)); m.items[0].files = own; } }); return readPackages([d]).finally(() => rmSync(d, { recursive: true, force: true })); }, right = { name: f.recording, sha256: sha(quiet(300)), bytes: quiet(300).length };
  const { items, problems } = await make([right]); assert.deepEqual(problems, []); assert.equal(items[0].files.length, 1);
  assert.match((await make([])).problems.join(), /the manifest does not name it/); assert.match((await make([{ ...right, sha256: H }])).problems.join(), /checksum/);
});
test("similar texts: every pair of the package and the Library, both ways, and a person answers for each", async () => {
  const LONG = Array.from({ length: 24 }, (_, i) => `harbour${i}`).join(" "), w = (n, prompt) => ({ ...setFile("writing_task", "A1", n), prompt }), read = (fs) => fs.map((f) => { const [c] = readLibraryFile("x", JSON.stringify(f)); assert.deepEqual(c.errors, []); return { external_id: c.external_id, title: c.title, entry: c.entry }; });
  const [a, b, c, d] = read([w("01", `Write to a friend. ${LONG}.`), w("02", `Tell your teacher about it. ${LONG}. ${Array.from({ length: 90 }, (_, i) => `meadow${i}`).join(" ")}`), w("03", "Describe your street in a short message to a new neighbour."), w("04", "Describe your school in a short message to a new classmate.")]);
  const [p, ...more] = similarPairs([a, c, b, d]); assert.equal(more.length, 0); assert.deepEqual([p.a, p.b, p.percent[0] >= 70, p.percent[1] >= 15], ["writing-a1-001", "writing-a1-002", true, true]); assert.match(p.shared.join(), /harbour0 .* harbour23/); assert.ok(p.rest > 50);
  assert.equal(similarPairs([b, c], [a]).length, 1); assert.equal(similarPairs([c], [a, b]).length, 0, "two of the Library are not asked about");
  const g = read([setFile("grammar_set", "B1", "05")])[0]; assert.ok(similarPairs([g, { ...g, external_id: "grammar-b1-099" }])[0].questions >= 3);
  const dir = mkdtempSync(join(tmpdir(), "library-similar-")), file = join(dir, "list.csv"), answer = (cells) => writeFileSync(file, readFileSync(file, "utf8").replace(/"","",""\r\n$/, `${cells.map((x) => `"${x}"`).join(",")}\r\n`)); try {
    assert.equal(writePairs(file, [p]), 1); assert.equal(writePairs(file, [p]), 0); assert.match(openPairs([p], readDecisions(file))[0].why, /nobody has answered/); const blank = readFileSync(file, "utf8");
    for (const [cells, re] of [[["repeat", "Reader, 2 January", "the same task"], /take one of them out/], [["yes", "Reader, 2 January", "fine to me"], /not an answer/], [["different", "Reader", "other tasks"], /the date/], [["different", "Reader, 2 January", ""], /say why/]]) { writeFileSync(file, blank); answer(cells); assert.match(openPairs([p], readDecisions(file))[0].why, re); }
    writeFileSync(file, blank); answer(["different", "Reader, 2 January", "other tasks"]); assert.deepEqual(openPairs([p], readDecisions(file)), []);
    const other = similarPairs([a, { ...b, entry: { ...b.entry, title: "Changed" } }]); assert.match(openPairs(other, readDecisions(file))[0].why, /nobody/, "an answer is for exactly these two texts"); assert.equal(writePairs(file, other), 1); assert.equal(readDecisions(file)[0].decision, "different"); assert.equal(readDecisions(file).length, 2);
    writeFileSync(file, readFileSync(file, "utf8").replaceAll('","', ";").replace(/^(\uFEFF?)"|"(\r?\n)"?/gm, "$1$2")); assert.deepEqual(openPairs([p], readDecisions(file)), [], "as Excel in Russian saves it");
    assert.throws(() => writePairs(join(ROOT, "list.csv"), [p]), /outside this public repository/); writeFileSync(file, "a,b\n1,2\n"); assert.throws(() => readDecisions(file), /not a list/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("the log survives a cut, and holds no text", () => {
  const d = mkdtempSync(join(tmpdir(), "library-runs-")); try {
    const log = openLog("local", H, d); log.add({ kind: "upload", path: "sets/x.mp3" }); appendFileSync(log.file, '{"kind":"upl'); assert.equal(readLog(log.file).length, 1); const again = openLog("local", H, d); again.add({ kind: "end" }); assert.deepEqual(readLog(log.file).map((l) => l.kind), ["upload", "end"]);
    assert.equal(statSync(log.file).mode & 0o777, 0o600); writeFileSync(log.file, 'x\n{"kind":"end"}\n'); assert.throws(() => readLog(log.file), /line 1 is damaged/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("a package inside this repository has to be ignored by git; the tool has no way to review or publish", () => {
  assert.ok(exposed(join(ROOT, "tests/ts/fixtures"))); assert.ok(!exposed(tmpdir()));
  for (const f of ["library-import.mjs", "library-guard.mjs", "library-similar.mjs"]) assert.doesNotMatch(readFileSync(join(ROOT, "scripts", f), "utf8"), /review_library_import|set_library_\w+_status|SUPABASE_SECRET|service_role/);
  for (const n of ["section-b1-001.json", "grammar-a1-001.json", "vocabulary-c2-010.json", "mixed-a2-003.json", "passage-b2-012.json", "writing-c1-001.json", "speaking-b1-007.json", "podcast-a1-01.json", "x/section-b1-001.m4a", "x/section-b1-001.wav", "x/section-b1-001.mp3", "library-import/a.json", "library-import-with-replacements.zip", "production-0123456789abcdef.jsonl"]) assert.equal(spawnSync("git", ["check-ignore", "-q", "--no-index", n], { cwd: ROOT }).status, 0, n);
});
test("no recording and no package is in this public repository", () => {
  const files = spawnSync("git", ["ls-files"], { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8" }).stdout.split("\n"); assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => !f.startsWith("tests/ts/fixtures/audio/") && /\.(mp3|m4a|wav|ogg)$|(^|\/)manifest\.json$|Jamy-Library-Import/i.test(f)), []);
});
