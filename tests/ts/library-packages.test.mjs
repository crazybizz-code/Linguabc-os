// scripts/library-import.mjs without a database: what a package must be, and where the tool may run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { batchesOf, mp3Seconds, readPackages, targetOf, uuidOf } from "../../scripts/library-import.mjs";
import { prepareFile } from "../../src/lib/library/files.ts";
import { createHash } from "node:crypto";
import { article, listening, podcast, reading } from "./fixtures/library.mjs";
import { makePackage, quiet } from "./fixtures/library-package.mjs";

const set = () => [article("01", "B1", "pka"), podcast("01", "A2", "pkb"), podcast("02", "A2", "pkc"), reading("01", "pkd"), listening("01", "pke")];
const read = (o, hold, files = set()) => { const dir = makePackage(files, o); try { return readPackages([dir], hold); } finally { rmSync(dir, { recursive: true, force: true }); } };
const wrong = (o, re, hold) => { const { problems } = read(o, hold); assert.ok(problems.some((p) => re.test(p)), problems.join("\n") || "nothing was found"); };

test("a right package: every recording finds its podcast or its section", () => {
  const { items, problems, notes } = read({ missing: ["podcast-a2-02"] }); assert.deepEqual(problems, []); assert.match(notes.join(), /podcast-a2-02: no recording yet/);
  const by = Object.fromEntries(items.map((x) => [x.material + x.external_id.slice(-2), x]));
  assert.deepEqual(by.listening_test01.audio.map((a) => a.section), ["s1", "s2", "s3", "s4"]); assert.deepEqual(by.podcast01.audio.map((a) => a.section), [null]); assert.deepEqual(by.podcast02.missing, ["podcast-a2-02"]); assert.equal(by.article01.audio.length, 0);
});
test("what does not belong together is refused", () => {
  wrong({ change: (m, d) => writeFileSync(join(d, "audio", m.items[1].audio[0].name), quiet(900)) }, /podcast-a2-01: .*checksum/);
  wrong({ change: (m, d) => writeFileSync(join(d, m.items[0].json_file), JSON.stringify({ ...article("01", "B1", "pka"), title: "Changed after packing" })) }, /article-b1-01: the JSON file is not the one/);
  wrong({ change: (m) => { m.items[1].audio[0].script_sha256 = "0".repeat(64); } }, /another version of the script/);
  wrong({ change: (m) => { m.items[4].audio[1].script_sha256 = createHash("sha256").update(listening("01", "pke").sections[1].script).digest("hex"); } }, /listening-mock-01-s2: the recording has no exam announcements/);
  wrong({ change: (m) => { const [a, b] = m.items[4].audio; [a.section_id, b.section_id] = [b.section_id, a.section_id]; } }, /listening-mock-01-s1: the recording was made from another version/);
  wrong({ change: (m) => { [m.items[1].audio, m.items[2].audio] = [m.items[2].audio, m.items[1].audio]; } }, /podcast-a2-02: the recording was made from another version/);
  wrong({ sound: (n, s, k) => (n.startsWith("podcast") ? quiet(200) : quiet(k)) }, /podcast-a2-02: the same recording as podcast-a2-01/);
  wrong({ sound: (n, s, k) => (n === "podcast-a2-01" ? quiet(k).subarray(0, -40) : quiet(k)) }, /cut off/);
  wrong({ sound: (n, s, k) => (n === "podcast-a2-01" ? Buffer.from("<html>not a recording</html>") : quiet(k)) }, /not an MP3/);
  wrong({ change: (m) => { m.items[1].audio[0].duration_seconds += 60; } }, /not as long/);
  wrong({ change: (m) => { m.items[4].audio.pop(); } }, /listening-mock-01-s4: its recording is missing and the manifest does not say so/);
  wrong({ change: (m) => { m.items[4].audio.pop(); } }, /not in the manifest/);
  wrong({ change: (m, d) => writeFileSync(join(d, "audio/extra.mp3"), quiet(5)) }, /extra\.mp3: is in the package but not in the manifest/);
  wrong({ change: (m) => { m.items[0].json_file = "../../../etc/passwd"; } }, /not in the package/);
  wrong({ change: (m) => { m.items.push(m.items[0]); } }, /article-b1-01: also in/);
  wrong({}, /on the hold list, but there is no such recording/, new Map([["podcast-z9-99", ""]]));
});
test("a recording on the hold list is known but not attached", () => {
  const { items, problems } = read({}, new Map([["listening-mock-01-s2", "strange words at the start"]])); assert.deepEqual(problems, []);
  assert.deepEqual(items.find((x) => x.material === "listening_test").audio.map((a) => a.held), [false, true, false, false]);
});
test("batches as the importer takes them", () => {
  const { items } = read({}, undefined, [...Array.from({ length: 27 }, (_, i) => article(String(i + 1).padStart(2, "0"), "B1", `n${i}q`)), ...Array.from({ length: 6 }, (_, i) => reading(`0${i + 1}`, `r${i}q`))]);
  assert.deepEqual(batchesOf(items).map((b) => [b.kind, b.items.length]), [["article", 25], ["article", 2], ["reading_test", 5], ["reading_test", 1]]);
});
test("the playing time and the stored name are those of the app", async () => {
  assert.equal(Math.round(mp3Seconds(quiet(1000))), 24); assert.equal(mp3Seconds(Buffer.concat([Buffer.from("ID3\x03\0\0\0\0\0\x05abcde", "latin1"), quiet(1000)])), mp3Seconds(quiet(1000)));
  const b = quiet(200), { createHash } = await import("node:crypto"), p = await prepareFile("a.mp3", new Uint8Array(b)); assert.equal(p.path, `sets/${uuidOf(createHash("sha256").update(b).digest("hex"))}.mp3`);
});
test("the local stack or staging, and never production", () => {
  assert.equal(targetOf("https://lgpxwpbaygwlaakajofb.supabase.co"), "staging"); assert.equal(targetOf("http://127.0.0.1:54321"), "local");
  for (const u of ["https://qycffcuuavtlojkxrkiz.supabase.co", "https://lgpxwpbaygwlaakajofb.supabase.co.example.com", "http://lgpxwpbaygwlaakajofb.supabase.co", "http://localhost.example.com:1", "https://example.com", ""]) assert.equal(targetOf(u), null, u);
  const dir = makePackage([article("01", "B1", "pka")]), go = (env, ...a) => { const r = spawnSync(process.execPath, ["--no-warnings", "scripts/library-import.mjs", ...a, dir], { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8", env: { ...process.env, LIBRARY_EMAIL: "a", LIBRARY_PASSWORD: "b", ...env } }); return r.stdout + r.stderr; };
  try {
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "https://qycffcuuavtlojkxrkiz.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x" }, "import"), /Production is refused/);
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "https://lgpxwpbaygwlaakajofb.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x" }, "import"), /say --staging/);
    assert.match(go({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_x" }, "import"), /PUBLISHABLE/); assert.match(go({}, "check", "--publish"), /there is no --publish/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("no recording and no package is in this public repository", () => {
  const files = spawnSync("git", ["ls-files"], { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8" }).stdout.split("\n"); assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => !f.startsWith("tests/ts/fixtures/audio/") && /\.(mp3|m4a|wav|ogg)$|(^|\/)manifest\.json$|Jamy-Library-Import/i.test(f)), []);
});
