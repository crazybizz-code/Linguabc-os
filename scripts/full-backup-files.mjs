// Part of full-backup.sh: reads every stored file of a project and checks its size (and its checksum, where the
// storage has one). It only asks for files; it never writes. The key comes from the environment and is never printed.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [list, dir] = process.argv.slice(2), { API, SUPABASE_SECRET_KEY: KEY } = process.env;
const files = readFileSync(list, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const url = (f) => `${API}/storage/v1/object/${encodeURIComponent(f.bucket)}/${f.name.split("/").map(encodeURIComponent).join("/")}`;
const bad = [], index = []; let next = 0, bytes = 0;
async function one(i) {
  const f = files[i]; let why = "";
  for (let n = 0; n < 4; n++) {
    if (n) await new Promise((r) => setTimeout(r, 500 * 2 ** n));
    try {
      const r = await fetch(url(f), { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, signal: AbortSignal.timeout(120_000) });
      if (!r.ok) { why = `answer ${r.status}`; await r.arrayBuffer(); if (r.status < 500 && r.status !== 429) break; continue; }
      const b = Buffer.from(await r.arrayBuffer()), tag = (f.etag ?? "").replaceAll('"', "");
      if (f.size != null && b.length !== Number(f.size)) { why = `${b.length} bytes instead of ${f.size}`; continue; }
      if (/^[0-9a-f]{32}$/.test(tag) && createHash("md5").update(b).digest("hex") !== tag) { why = "another checksum"; continue; }
      const as = String(i).padStart(6, "0"); writeFileSync(join(dir, as), b); index[i] = JSON.stringify({ as, bucket: f.bucket, name: f.name, size: b.length }); bytes += b.length; return;
    } catch (e) { why = e.name; }
  }
  bad.push(`${f.bucket}, file ${i + 1}: ${why}`);
}
await Promise.all(Array.from({ length: 6 }, async () => { while (next < files.length) await one(next++); }));
if (bad.length) { console.error(`${bad.length} of ${files.length} files could not be read:\n  ${bad.slice(0, 20).join("\n  ")}`); process.exit(1); }
writeFileSync(join(dir, "index"), index.join("\n") + (index.length ? "\n" : ""));
console.log(`${files.length} stored files read, ${(bytes / 1048576).toFixed(1)} MB`);
