// A mentor's approval keeps the AI's result exactly, and the browser counts as the database does (0111).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiMarks, aiValue, ALL_SPEAKING, handParts, handState, markByHand } from "../../src/lib/assessment/by-hand.ts";
import { LEVEL_CRITERIA, levelPercent } from "../../src/lib/assessment/levels.ts";
import { bandPercent, finalScore } from "../../src/lib/assessment/score.ts";
import { bandText, buildViews } from "../../src/lib/assessment/view.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { BANDS, down, exact, LEVEL, MARKS, SPEAKING, SPEAKING_CASES, SPOKEN, WRITING } from "./approval-cases.mjs";

const item = (names, m, key = "band") => ({ type: "open", criteria: names.map((name, i) => ({ name, [key]: Array.isArray(m) ? m[i] : m })) });
const sum = (a) => a.reduce((x, y) => x + y, 0);

test("4,000 Speaking results: opened and used without a change, the band and the score stay the AI's", () => {
  const parts = handParts("ielts_academic", SPEAKING); let notHalf = 0;
  for (const c of SPEAKING_CASES) {
    const all = Object.values(c).flatMap((x) => x.criteria.map((y) => y.band * 2)), total = sum(all);
    const band = Math.floor(total / 24) / 2, score = exact(total * 100, 24 * 18);   // one sum over every answer
    const ai = aiMarks(c, parts, SPEAKING), { bands } = handState(null, ai);
    assert.equal(sum(Object.values(ai).map((m) => m.sum)), total);
    if (Object.values(bands).some((b) => !Number.isInteger(b * 2))) notHalf++;
    // with the AI's result beside it: that result; without it: the same numbers, counted again
    assert.deepEqual(markByHand(SPEAKING, parts, bands, {}, undefined, ai, { band: 1, score: 1.23 }), { band: 1, score: 1.23, changed: false, items: { [ALL_SPEAKING]: { criteria: SPOKEN.map((name) => ({ name, ai: true })) } } });
    const r = markByHand(SPEAKING, parts, bands, {}, undefined, ai);
    assert.deepEqual([r.band, r.score, r.changed], [band, score, false]);
    // one criterion changed: the other three still count exactly
    const k = `${ALL_SPEAKING}:${SPOKEN[1]}`, v = bands[k] === 9 ? 8.5 : 9, n = markByHand(SPEAKING, parts, { ...bands, [k]: v }, {}, undefined, ai, { band, score });
    const changed = total - ai[k].sum + v * 2 * 6;
    assert.deepEqual([n.changed, n.band, n.score], [true, Math.floor(changed / 24) / 2, exact(changed * 100, 24 * 18)]);
    assert.deepEqual(n.items[ALL_SPEAKING].criteria.filter((x) => x.ai).length, 3);
  }
  assert.ok(notHalf > 3500, "the cases do have means that are no half");
});

test("a mean of 6.25 is shown as it is and never rounded to 6.5", () => {
  const qs = SPEAKING.slice(2, 5).concat(SPEAKING[5]), c = Object.fromEntries(qs.map((q, i) => [q.id, { ...item(SPOKEN, [6, 6, 6.5, 6.5][i]), type: "speak" }])), parts = handParts("ielts_academic", qs), ai = aiMarks(c, parts, qs);
  assert.equal(aiValue(ai[`${ALL_SPEAKING}:Pronunciation`]), 6.25); assert.equal(bandText(6.25), "6.25"); assert.equal(bandText(6), "6.0");
  assert.equal(markByHand(qs, parts, handState(null, ai).bands, {}, undefined, ai).band, 6);
});

test("all 361 pairs of Writing bands: Task 2 twice, and the exact percentage", () => {
  const parts = handParts("ielts_general", WRITING); let n = 0;
  for (const a of BANDS) for (const b of BANDS) {
    n++;
    const c = { a: item(parts[0].criteria, a), b: item(parts[1].criteria, b) }, ai = aiMarks(c, parts, WRITING), { bands } = handState(null, ai);
    const pa = Math.round(bandPercent(a) * 100), pb = Math.round(bandPercent(b) * 100);
    const want = [down((a + 2 * b) / 3), exact(pa + pb, 200)];
    for (const r of [markByHand(WRITING, parts, bands, {}, undefined, ai), markByHand(WRITING, parts, bands)]) assert.deepEqual([r.band, r.score], want, `${a} + ${b}`);
  }
  assert.equal(n, 361);
  assert.equal(finalScore({ objectiveEarned: 0, objectiveTotal: 0, subjective: [{ marks: 10, percent: 44.44 }, { marks: 10, percent: 88.89 }], objectiveWeight: null }), 66.67, "4 and 8: 66.665 goes up");
});

test("all 14,641 sets of marks out of 5: apart from the bands, and unchanged by an approval", () => {
  const parts = handParts("general", LEVEL), names = LEVEL_CRITERIA.open; let n = 0;
  for (const a of MARKS) for (const b of MARKS) for (const c of MARKS) for (const d of MARKS) {
    n++;
    const m = [a, b, c, d], want = exact(sum(m) * 2 * 100, 40), ai = aiMarks({ g: item(names, m, "mark") }, parts, LEVEL);
    const r = markByHand(LEVEL, parts, handState(null, ai).bands, {}, undefined, ai);
    if (levelPercent(m) !== want || r.score !== want || r.band !== null || r.changed) assert.fail(`${m}: ${levelPercent(m)} ${JSON.stringify(r)} ${want}`);
  }
  assert.equal(n, 14641);
  assert.deepEqual(aiMarks({ g: item(names, 6, "band") }, parts, LEVEL), {}, "a band is no mark for the level");
});

test("marks that are the mentor's: other criteria with the same percentage are a change; the AI's own number chosen again is not", () => {
  const parts = handParts("ielts_general", WRITING), ai = aiMarks({ a: item(parts[0].criteria, 6), b: item(parts[1].criteria, 6) }, parts, WRITING), { bands } = handState(null, ai), whole = { band: 6, score: 66.67 };
  const by = (x) => markByHand(WRITING, parts, { ...bands, ...x }, {}, undefined, ai, whole);
  const same = by({ "b:Task Response": 7, "b:Lexical Resource": 5 });
  assert.deepEqual([same.changed, same.band, same.score], [true, 6, 66.67]);
  assert.equal(by({ "b:Task Response": 6 }).changed, false);
  assert.equal(by({ "b:Task Response": undefined }), null, "a mark is missing: no result to save");
});

test("a part the AI did not mark whole is the mentor's to give", () => {
  const c = structuredClone(SPEAKING_CASES[0]); delete c.s4;
  assert.deepEqual(aiMarks(c, handParts("ielts_academic", SPEAKING), SPEAKING), {});
  assert.deepEqual(aiMarks(null, handParts("ielts_academic", SPEAKING), SPEAKING), {});
});

test("the marks open again as they were given; after another AI result an uneven one is asked for", () => {
  const ai = { ":speaking:Pronunciation": { sum: 37, n: 3, weighted: 370, marks: 30 } }, mine = { ":speaking": { type: "speak", feedback: "Slow down.", criteria: [{ name: "Pronunciation", band: 6.17, from: "ai" }, { name: "Lexical Resource", band: 7 }] } };
  assert.deepEqual(handState(mine, ai), { bands: { ":speaking:Pronunciation": 37 / 6, ":speaking:Lexical Resource": 7 }, feedback: { ":speaking": "Slow down." } });
  assert.equal(handState(mine, ai, null, false).bands[":speaking:Pronunciation"], undefined);
});

test("the staff page: the result the student has, and the AI's own beside it", () => {
  const at = "2027-01-02T10:00:00Z", v = (o) => ({ submission_id: "s", version: 1, source: "ai", band: 6, final_score: 66.67, flags: [], feedback: null, items: { q: { type: "open", band: 6 } }, created_at: at, ...o });
  const view = (m, kind) => buildViews([], [v({ id: "a" }), v({ id: "m", version: 2, source: "mentor", based_on: "a", ...m })], [{ id: "r", submission_id: "s", kind, assessment_id: "m", supersedes: null, created_at: at }]).get("s");
  const o = view({ band: 7, by_criteria: false }, "override");
  assert.deepEqual([o.final, o.ai.band, o.mine], [{ band: 7, score: 66.67, byMentor: true }, 6, undefined], "a band alone brings no criteria");
  assert.ok(view({ by_criteria: true }, "override").mine);
});

test("the form and the save refuse half a set of marks, in every language", () => {
  const form = readFileSync(new URL("../../src/app/(staff)/homework/[id]/review.tsx", import.meta.url), "utf8"), save = readFileSync(new URL("../../src/app/(staff)/actions.ts", import.meta.url), "utf8"), sql = readFileSync(new URL("../../supabase/migrations/0111_mentor_approval.sql", import.meta.url), "utf8");
  for (const m of ["Some criteria have no mark. Give every criterion a mark, or go back to the marks you started with.", "The band is empty. Give a band from 0 to 9."]) {
    assert.ok(form.includes(m) && save.includes(m), m); assert.ok(uz[m] && ru[m], m);
  }
  for (const [, m] of sql.matchAll(/raise exception '([A-Z][^%']+)'/g)) if (!m.startsWith("0111")) assert.ok(uz[m] && ru[m], m);
});
