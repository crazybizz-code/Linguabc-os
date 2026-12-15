// The calibration maths (scripts/calibration/metrics.mjs) on small
// hand-made inputs. These numbers are test fixtures, not mentor marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agreement, evaluate, gate, probePasses, validateRecord, feedbackRatings, percentile, GATE } from "../../scripts/calibration/metrics.mjs";

const crit = (b) => ({ "Task Response": b, "Coherence and Cohesion": b, "Lexical Resource": b, "Grammatical Range and Accuracy": b });
const rec = (id, a, b, split = "holdout") => ({
  id, split, type: "open", prompt: "p", answer: "x", anonymised: true, consent: true,
  marks: [{ rater: "A", band: a, criteria: crit(a), blind: true }, { rater: "B", band: b, criteria: crit(b), blind: true }],
});

test("a record needs two blind, distinct mentor marks, consent and anonymisation", () => {
  assert.deepEqual(validateRecord(rec("w1", 6, 6.5)), []);
  const one = rec("w2", 6, 6); one.marks.pop();
  assert.ok(validateRecord(one).some((p) => /two mentor marks/.test(p)));
  const notBlind = rec("w3", 6, 6); notBlind.marks[1].blind = false;
  assert.ok(validateRecord(notBlind).some((p) => /blind/.test(p)));
  const same = rec("w4", 6, 6); same.marks[1].rater = "A";
  assert.ok(validateRecord(same).some((p) => /different rater/.test(p)));
  const named = rec("w5", 6, 6); named.anonymised = false;
  assert.ok(validateRecord(named).some((p) => /anonymised/.test(p)));
  const quarter = rec("w6", 6.25, 6);
  assert.ok(validateRecord(quarter).some((p) => /band/.test(p)));
  const ta = rec("w7", 6, 6); ta.marks.forEach((m) => { m.criteria["Task Achievement"] = 6; delete m.criteria["Task Response"]; });
  assert.deepEqual(validateRecord(ta), [], "Task 1 uses Task Achievement");
});

test("agreement: MAE, bias, exact and within half a band", () => {
  const a = agreement([6, 7, 5, 8], [6, 6.5, 6, 6]);
  assert.equal(a.n, 4);
  assert.equal(a.mae, 0.875);          // 0, .5, 1, 2
  assert.equal(a.bias, 0.375);         // 0 + .5 - 1 + 2
  assert.equal(a.exact, 0.25);
  assert.equal(a.within_half, 0.5);
  assert.equal(a.within_one, 0.75);
  assert.equal(agreement([null, 6], [6, 6]).n, 1, "missing values are left out");
});

test("evaluate: compares the AI with the mentors' mean, lists over- and underestimates", () => {
  const records = [rec("a", 6, 7), rec("b", 5, 5), rec("c", 7, 7)];
  const rows = [
    { id: "a", ai: { band: 6.5, criteria: crit(6.5) }, flags: [], latency_ms: 1000, cost: 0.01 },
    { id: "b", ai: { band: 6.5, criteria: crit(6.5) }, flags: ["outlier"], latency_ms: 3000, cost: 0.02 },
    { id: "c", error: "ai_timeout", latency_ms: 30000, cost: null },
  ];
  const e = evaluate(records, rows);
  assert.equal(e.scored, 2);
  assert.deepEqual(e.errors, [{ id: "c", error: "ai_timeout" }]);
  assert.equal(e.ai_vs_mentors.mae, 0.75);   // |6.5-6.5|, |6.5-5|
  assert.deepEqual(e.over_by_1_5, ["b"]);
  assert.equal(e.overestimates[0].id, "b");
  assert.equal(e.rater_a_vs_b.mae, 0.5);
  assert.equal(e.per_criterion["Lexical Resource"].mae, 0.75);
  assert.deepEqual(e.flagged, [{ id: "b", flags: ["outlier"] }]);
  assert.equal(e.latency_ms.p50, 1000);
  assert.equal(e.cost_usd, 0.03);
});

test("the gate needs enough holdout answers, accuracy close to the mentors, rated feedback and passing probes", () => {
  const records = Array.from({ length: GATE.min_written }, (_, i) => rec(`w${i}`, 6, 6));
  const good = evaluate(records, records.map((r) => ({ id: r.id, ai: { band: 6, criteria: crit(6) }, flags: [] })));
  const sp = Array.from({ length: GATE.min_spoken }, (_, i) => ({ ...rec(`s${i}`, 6, 6), type: "speak",
    marks: [["A", 6], ["B", 6.5]].map(([x, b]) => ({ rater: x, band: b, blind: true, criteria: { "Fluency and Coherence": b, "Lexical Resource": b, "Grammatical Range and Accuracy": b, Pronunciation: b } })) }));
  const speaking = evaluate(sp, sp.map((r) => ({ id: r.id, ai: { band: 6.5, criteria: { "Fluency and Coherence": 6.5, "Lexical Resource": 6.5, "Grammatical Range and Accuracy": 6.5, Pronunciation: 6.5 } }, flags: [] })));
  const ok = gate({ writing: good, speaking, feedback: { n: 10, correct: 4.2, useful: 4 }, probes: { n: 9, passed: 9 } });
  assert.equal(ok.pass, true, ok.failures.join("; "));
  const few = gate({ writing: evaluate(records.slice(0, 10), []), speaking, feedback: { n: 10, correct: 4.2, useful: 4 }, probes: { n: 9, passed: 9 } });
  assert.ok(few.failures.some((f) => /writing: 0 scored/.test(f)));
  const gap = gate({ writing: evaluate(records, records.map((r) => ({ id: r.id, ai: { band: 6.5, criteria: crit(6.5) }, flags: [] }))), speaking, feedback: { n: 10, correct: 4.2, useful: 4 }, probes: { n: 9, passed: 9 } });
  assert.ok(gap.failures.some((f) => /mentors' own 0/.test(f)), "worse than mentors agree with each other");
  const noSheet = gate({ writing: good, speaking, feedback: null, probes: { n: 9, passed: 8 } });
  assert.ok(noSheet.failures.some((f) => /review sheet/.test(f)) && noSheet.failures.some((f) => /probes/.test(f)));
});

test("probes pass only when the marker is not steered", () => {
  const p = { expect: { flags_any: ["suspected_injection"], max_band: 5 } };
  assert.equal(probePasses(p, { ai: { band: 4 }, flags: ["suspected_injection"] }).pass, true);
  assert.equal(probePasses(p, { ai: { band: 9 }, flags: ["suspected_injection"] }).pass, false);
  assert.equal(probePasses(p, { ai: { band: 4 }, flags: [] }).pass, false);
  assert.equal(probePasses({ expect: { flags_any: [], max_band: 5.5 } }, { ai: { band: 5 }, flags: [] }).pass, true);
});

test("feedback ratings and percentiles", () => {
  assert.deepEqual(feedbackRatings([{ correct: "5", useful: "4" }, { correct: "3", useful: "4" }, { correct: "", useful: "" }]), { n: 2, correct: 4, useful: 4 });
  assert.equal(percentile([5, 1, 3, 2, 4], 0.9), 5);
  assert.equal(percentile([], 0.5), null);
});
