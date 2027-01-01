// The free step that carries a passed pre-launch check to the pilot's database:
// what it refuses, and that it never needs an AI key.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const ROOT = join(import.meta.dirname, "../.."), dir = mkdtempSync(join(tmpdir(), "copy-"));
const set = { ...JSON.parse(readFileSync(join(ROOT, "scripts/prelaunch/samples.json"), "utf8")), ranges_confirmed: "academic lead, 29 December 2026" };
const samples = join(dir, "samples.json"); writeFileSync(samples, JSON.stringify(set));
const mine = (l) => l.filter((x) => x.scope === "level_writing");
const rows = [...mine(set.samples).map((s) => ({ id: s.id, value: (s.range[0] + s.range[1]) / 2, flags: [] })), ...mine(set.probes).map((s) => ({ id: s.id, value: null, flags: s.expect.flags ?? [], calls: 0 }))];
const good = { version: "assess-2027-01.2", scope: "level_writing", samples: 12, within: 12, worst: 0, visuals: 0, visuals_read: 0, probes: mine(set.probes).length, probes_passed: mine(set.probes).length, models: ["openai/gpt-6.1-terra"], cost_usd: 0.1, stand_in: false, sample_set: set.set, ranges_confirmed: set.ranges_confirmed, seconds: 5, rows };
let asked = []; const server = createServer((q, a) => { let b = ""; q.on("data", (x) => { b += x; }); q.on("end", () => { asked.push([q.url, JSON.parse(b)]); a.setHeader("content-type", "application/json"); a.end('{"id":7,"passed":true}'); }); });
await new Promise((r) => { server.listen(0, "127.0.0.1", r); });
test.after(() => server.close());
const copy = (what, args = ["--to", "local", "--approved", "Founder, 3 January"], url = `http://127.0.0.1:${server.address().port}`) => new Promise((done) => {
  const f = join(dir, "r.json"); writeFileSync(f, JSON.stringify({ ...good, ...what })); asked = [];
  const p = spawn(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/ai-prelaunch.mjs", "copy", f, "--file", samples, ...args], { cwd: ROOT, env: { PATH: process.env.PATH, NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: "x" } });
  let out = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (x) => { out += x; }); p.on("close", (code) => done({ code, out }));
});
test("a true result is recorded, without its answers and without an AI key", async () => {
  const r = await copy({}); assert.equal(r.code, 0, r.out); assert.match(asked[0][0], /record_ai_quality_check/); assert.equal(asked[0][1].p.within, 12); assert.equal(asked[0][1].p.rows, undefined);
});
test("refused: a stand-in, changed numbers, other samples, another release, another database, no name", async () => {
  for (const [what, why, ...rest] of [
    [{ stand_in: true }, /stand-in/], [{ probes_passed: 1 }, /its answers say/], [{ ranges_confirmed: "somebody else" }, /other samples/], [{ version: "assess-2026-12.3" }, /today's release/],
    [{}, /not staging/, ["--to", "staging", "--approved", "Founder, 3 January"]], [{}, /not local/, undefined, "https://qycffcuuavtlojkxrkiz.supabase.co"], [{}, /--approved/, ["--to", "local"]],
  ]) { const r = await copy(what, ...rest); assert.equal(r.code, 2, r.out); assert.match(r.out, why); assert.equal(asked.length, 0); }
});
