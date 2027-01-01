// The browser's numbers against the real functions of 0111, case by case: 4,000 Speaking results, all 361 pairs of Writing bands,
// all 14,641 sets of marks out of 5. Run by supabase/tests/run.sh with the name of a copy of its database in $DB.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { aiMarks, handParts, handState, markByHand } from "../../src/lib/assessment/by-hand.ts";
import { LEVEL_CRITERIA } from "../../src/lib/assessment/levels.ts";
import { BANDS, LEVEL, MARKS, SPEAKING, SPEAKING_CASES, WRITING } from "./approval-cases.mjs";

const DB = process.env.DB;
if (!DB) throw new Error("run through supabase/tests/run.sh");
const psql = (q) => execFileSync("psql", ["-X", "-qtA", "-v", "ON_ERROR_STOP=1", "-d", DB], { input: q, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
const later = (q) => new Promise((ok, no) => {
  const p = spawn("psql", ["-X", "-qtA", "-v", "ON_ERROR_STOP=1", "-d", DB]); let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d)); p.on("close", (c) => (c ? no(new Error(err)) : ok(out.trim()))); p.stdin.end(q);
});
const id = { writing: "11100000-0000-0000-0000-000000000001", speaking: "11100000-0000-0000-0000-000000000002", test: "11100000-0000-0000-0000-000000000003", level: "11100000-0000-0000-0000-000000000004" };
const work = (key, course, questions, exam) => `insert into assignments (id, center_id, title, skill, level, source, course, content, created_by) select '${id[key]}', center_id, 'Approval', 'writing', 'B1', 'upload', '${course}', '${JSON.stringify({ ...(exam ? { exam } : {}), questions })}', id from memberships order by created_at, id limit 1;`;
psql(`set session_replication_role = replica; ${work("writing", "ielts_general", WRITING)} ${work("speaking", "ielts_academic", SPEAKING)} ${work("test", "ielts_academic", SPEAKING, "speaking")} ${work("level", "general", LEVEL)}`);

/** For each case the marks as the form sends them: mentor_marks as "band|score|changed", and with `ai` what the AI's own result is. */
async function database(key, cases) {
  const parts = Array.from({ length: Math.ceil(cases.length / 7400) }, (_, i) => cases.slice(i * 7400, (i + 1) * 7400));   // side by side, or it takes a minute
  return (await Promise.all(parts.map((p) => some(key, p)))).flat();
}
async function some(key, cases) {
  const out = (await later(`create temp table t (o serial, ai jsonb, items jsonb);\ncopy t (ai, items) from stdin;\n${cases.map((c) => `${JSON.stringify(c.ai)}\t${JSON.stringify(c.items)}`).join("\n")}\n\\.
    select concat_ws('|', coalesce(m->>'band', '-'), m->>'score', m->>'changed',
      coalesce(app.result_estimate('${id[key]}', ai)->>'band', app.items_band('${id[key]}', ai, false)::text, '-'),
      app.assessment_score('${id[key]}', '{}', app.item_percents('${id[key]}', ai))->>'final')
      from t cross join lateral (select app.mentor_marks('${id[key]}', '{}', ai, items) as m offset 0) x order by o;`)).split("\n");
  assert.equal(out.length, cases.length);
  return out.map((l) => { const [b, s, c, ab, as] = l.split("|"), n = (x) => (x === "-" ? null : Number(x)); return { band: n(b), score: n(s), changed: c === "true", aiBand: n(ab), aiScore: n(as) }; });
}
const item = (names, m, key) => { const v = names.map((_, i) => (Array.isArray(m) ? m[i] : m)); return { type: "open", ...(key === "band" ? { band: v[0], percent: Number(((v[0] * 100) / 9).toFixed(2)) } : { scale: "level", percent: v.reduce((a, b) => a + b, 0) * 5 }), criteria: names.map((name, i) => ({ name, [key]: v[i] })) }; };
async function compare(key, course, questions, ais, change) {
  const parts = handParts(course, questions);
  const cases = ais.flatMap((ai) => {
    const marks = aiMarks(ai, parts, questions), { bands } = handState(null, marks), k = Object.keys(bands)[1], other = { ...bands, [k]: change(bands[k]) };
    return [bands, other].map((b) => { const r = markByHand(questions, parts, b, {}, undefined, marks); return { ai, items: r.items, r }; });
  });
  const db = await database(key, cases);
  cases.forEach(({ r }, i) => {
    const d = db[i];
    assert.deepEqual([r.band, r.score, r.changed], [d.band, d.score, d.changed], `case ${i}: ${JSON.stringify(cases[i].items)}`);
    assert.equal(r.changed, i % 2 === 1);
    if (!r.changed) assert.deepEqual([d.band, d.score], [d.aiBand, d.aiScore], `the AI's own result, case ${i}`);
  });
  return cases.length / 2;
}

test("4,000 Speaking results, as homework and as a timed test: the same band and score, and the browser's", async () => {
  assert.equal(await compare("speaking", "ielts_academic", SPEAKING, SPEAKING_CASES, (v) => (v === 9 ? 8 : 9)), 4000);
  assert.equal(await compare("test", "ielts_academic", SPEAKING, SPEAKING_CASES, (v) => (v === 0 ? 1 : 0)), 4000);
});
test("all 361 pairs of Writing bands", async () => {
  const [a, b] = handParts("ielts_general", WRITING);
  assert.equal(await compare("writing", "ielts_general", WRITING, BANDS.flatMap((x) => BANDS.map((y) => ({ a: item(a.criteria, x, "band"), b: item(b.criteria, y, "band") }))), (v) => (v >= 5 ? v - 0.5 : v + 0.5)), 361);
});
test("all 14,641 sets of marks out of 5", async () => {
  const n = LEVEL_CRITERIA.open;
  assert.equal(await compare("level", "general", LEVEL, MARKS.flatMap((a) => MARKS.flatMap((b) => MARKS.flatMap((c) => MARKS.map((d) => ({ g: item(n, [a, b, c, d], "mark") }))))), (v) => (v >= 2.5 ? v - 0.5 : v + 0.5)), 14641);
});
