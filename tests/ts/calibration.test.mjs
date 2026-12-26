// The calibration maths (scripts/calibration/metrics.mjs) on small
// hand-made inputs. These numbers are test fixtures, not mentor marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agreement, assignSplits, clearlyOut, compare, homeworkShortcomings, shortcomings, evaluate, gate, identifying, interval, probePasses, rankCorrelation, repeatability, shuffled, validateRecord, feedbackRatings, percentile, GATE } from "../../scripts/calibration/metrics.mjs";
import { addMarks, cell, mentorSheets, parseCsv } from "../../scripts/calibration/sheets.mjs";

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

const SP = (b) => ({ "Fluency and Coherence": b, "Lexical Resource": b, "Grammatical Range and Accuracy": b, Pronunciation: b });
const spoken = (id, a, b = a, more = {}) => ({ ...rec(id, 6, 6), type: "speak", audio_file: `${id}.webm`, marks: [["A", a], ["B", b]].map(([rater, band]) => ({ rater, band, blind: true, criteria: SP(band) })), ...more });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** Each answer once, and the first ten twice more. */
const rowsOf = (records, band, c = crit, more = {}) => [undefined, 2, 3].flatMap((again) => (again ? records.slice(0, 10) : records).map((r, i) => ({ id: r.id, ai: { band: band(r, i, again), criteria: c(band(r, i, again)) }, flags: [], latency_ms: 1000, cost: 0.01, ...(again ? { again } : {}), ...more })));

test("the gate needs enough holdout answers, accuracy close to the mentors, rated feedback and passing probes", () => {
  const records = many(GATE.min_written, (i) => rec(`w${i}`, 6, 6)), sp = many(GATE.min_spoken, (i) => spoken(`s${i}`, 6, 6.5));
  const good = evaluate(records, rowsOf(records, () => 6)), speaking = evaluate(sp, rowsOf(sp, () => 6.5, SP));
  const rest = { feedback: { n: 10, correct: 4.2, useful: 4 }, probes: { n: 9, passed: 9 }, dataset: { written: 80, spoken: 50 } };
  const ok = gate({ writing: good, speaking, ...rest });
  assert.equal(ok.pass, true, ok.failures.join("; "));
  const fails = (over, why) => assert.ok(gate({ writing: good, speaking, ...rest, ...over }).failures.some((f) => why.test(f)), String(why));
  fails({ writing: evaluate(records.slice(0, 10), []) }, /writing: 0 scored/);
  fails({ writing: evaluate(records, rowsOf(records, () => 6.5)) }, /mentors' own 0/);
  fails({ writing: evaluate(records, rowsOf(records, () => 6.5)) }, /0.5 of a band too high on average/);
  fails({ writing: evaluate(records, rowsOf(records, () => 5.5)) }, /too low on average/);
  fails({ writing: evaluate(records, rowsOf(records, (_r, i, again) => (again === 2 && i < 10 ? 7 : 6))) }, /1 apart on average/);
  fails({ writing: evaluate(records, records.map((r) => ({ id: r.id, ai: { band: 6, criteria: crit(6) } }))) }, /0 answers marked three times/);
  fails({ dataset: { written: 79, spoken: 50 } }, /79 written answers, need 80/); fails({ dataset: { written: 80, spoken: 49 } }, /49 recordings, need 50/);
  fails({ feedback: null }, /review sheet/); fails({ probes: { n: 9, passed: 8 } }, /probes/);
  assert.equal(gate({ writing: good, speaking: null, ...rest, dataset: { written: 80, spoken: 0 }, parts: ["writing"] }).pass, true, "a set-up for writing is judged on writing");
});

test("an accent that costs a band is found", () => {
  const sp = many(40, (i) => spoken(`s${i}`, 6, 6, { first_language: i % 2 ? "uz" : "ru" }));
  const e = evaluate(sp, rowsOf(sp, (r) => (r.first_language === "uz" ? 5.5 : 6.5), SP));
  assert.equal(e.ai_vs_mentors.bias, 0, "invisible on average"); assert.deepEqual([e.by_first_language.uz.bias, e.by_first_language.ru.bias], [-0.5, 0.5]);
  assert.ok(gate({ speaking: e, parts: ["speaking"] }).failures.some((f) => /speakers of "uz" are marked lower than speakers of "ru"/.test(f)));
});

test("a set-up that does not judge pronunciation gets no band, and cannot pass", () => {
  const sp = many(30, (i) => spoken(`s${i}`, 4 + (i % 5) / 2));
  const e = evaluate(sp, sp.map((r, i) => ({ id: r.id, ai: null, partial: { ...SP(4 + (i % 5) / 2), Pronunciation: null }, speech_scores: { accuracy: 60 + (i % 5) * 5 }, latency_ms: 1, cost: 0.04 })));
  assert.equal(e.scored, 0); assert.equal(e.per_criterion.Pronunciation.n, 0); assert.deepEqual([e.per_criterion["Lexical Resource"].n, e.per_criterion["Lexical Resource"].mae], [30, 0]);
  assert.deepEqual(e.speech_scores_vs_pronunciation, { accuracy: { n: 30, rho: 1 } }, "its scores are compared, not turned into a band");
  assert.ok(gate({ speaking: e, parts: ["speaking"] }).failures.some((f) => /0 scored/.test(f)));
});

test("comparing: the cheapest that meets every threshold, never one that misses one", () => {
  const records = many(50, (i) => rec(`w${i}`, 6, 6));
  const entry = (name, band, cost, failures = []) => ({ name, result: evaluate(records, rowsOf(records, band, crit, { cost })), failures });
  const half = (every) => (_r, i) => (i % every ? 6 : 6.5);
  assert.equal(compare([entry("dear", () => 6, 0.02), entry("cheap", half(10), 0.005)]).suggested, "cheap");          // 0.05 more error, at most 0.1
  const c = compare([entry("dear", () => 6, 0.02), entry("cheap", half(2), 0.005)]); assert.equal(c.suggested, "cheap"); assert.match(c.why, /dear has the smallest error/);
  assert.equal(compare([entry("dear", () => 6, 0.02), entry("cheap", half(2), 0.005, ["MAE"])]).suggested, "dear", "no price makes up for a missed threshold");
  assert.equal(compare([entry("dear", () => 6, 0.02), entry("free?", () => 6, null)]).suggested, "dear", "a cost nobody knows is not the lowest");
  assert.equal(compare([entry("dear", () => 6, 0.02), { ...entry("cheap", () => 6, 0.005), complete: false }]).suggested, "dear", "it has not marked every answer yet");
  assert.equal(compare([entry("dear", () => 6, 0.02, ["probes"]), entry("cheap", half(2), 0.005)]).suggested, "cheap", "what fails is not chosen");
  const none = compare([entry("a", () => 9, 0.02, ["MAE"])]); assert.equal(none.suggested, null); assert.match(none.why, /Teachers go on marking/);
  const t = compare([entry("dear", () => 6, 0.02), entry("cheap", half(2), 0.005)]).table[0]; assert.equal(t.against_best.n, 50); assert.equal(t.against_best.more_error, 0.25); assert.equal(t.usd_per_answer, 0.005);
});

test("development: the same thresholds without the two counts, and only the surely weak stop early", () => {
  const records = many(12, (i) => rec(`w${i}`, 6, 6, "dev")), run = (band) => evaluate(records, rowsOf(records, band, crit, { cost: 0.01 }));
  const good = run(() => 6), weak = run(() => 7.5), unsure = run((_r, i) => (i % 2 ? 6 : 7));
  assert.deepEqual(shortcomings("writing", good, 50, { dev: true }), []); assert.ok(shortcomings("writing", good, 50).length, "never enough for the gate");
  assert.ok(shortcomings("writing", weak, 50, { dev: true }).some((x) => /MAE 1.5/.test(x)));
  assert.ok(clearlyOut(weak).length); assert.deepEqual(clearlyOut(good), []);
  assert.ok(shortcomings("writing", unsure, 50, { dev: true }).length); assert.deepEqual(clearlyOut(unsure), [], "12 answers cannot settle it: it goes on");
  assert.deepEqual(compare([{ name: "weak", result: weak, failures: [] }, { name: "good", result: good, failures: [] }]).go_on, ["good"]);
  assert.match(clearlyOut(evaluate(records, records.map((r, i) => (i < 4 ? { id: r.id, error: "invalid_output" } : { id: r.id, ai: { band: 6, criteria: crit(6) } }))))[0], /no result for 4 of 12/);
});

test("weak homework marks cannot hide behind good essays", () => {
  const records = many(75, (i) => rec(`w${i}`, 6, 6)), rows = (n, off) => rowsOf(records, (_r, i) => (i < n ? 6 + off : 6), crit).map((r, i) => ({ ...r, task: i < n ? "writing_practice" : "writing_t2" }));
  assert.ok(evaluate(records, rows(19, 1)).ai_vs_mentors.mae <= 0.5); assert.ok(homeworkShortcomings(evaluate(records, rows(19, 1))).some((x) => /MAE 1 /.test(x)));
  assert.deepEqual(homeworkShortcomings(evaluate(records, rows(19, 0))), []); assert.match(homeworkShortcomings(evaluate(records, rows(9, 0)))[0], /need 15/);
});

test("the statistics: rank correlation, intervals, repeats", () => {
  assert.equal(rankCorrelation([1, 2, 3, 4, 5], [10, 20, 30, 40, 90]).rho, 1); assert.equal(rankCorrelation([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]).rho, -1); assert.equal(rankCorrelation([1, 2], [1, 2]).rho, null);
  const i = interval([0, 0.5, -0.5, 0, 0.5, 0, 0, 0.5]); assert.ok(i[0] <= 0.125 && i[1] >= 0.125); assert.deepEqual(i, interval([0, 0.5, -0.5, 0, 0.5, 0, 0, 0.5]), "the same every time"); assert.equal(interval([1]), null);
  assert.deepEqual(repeatability([[1, 6], [2, 6], [1, 6], [2, 7], [1, 6.5], [2, 6]].map(([id, band]) => ({ id, ai: { band } }))), { n: 2, mean_change: 0.75, same: 0, max_change: 1 });
});

test("work with something that identifies a person is refused", () => {
  for (const s of ["call me +998 90 123 45 67", "998901234567", "my mail is ali@mail.ru", "see https://t.me/ali", "write to @ali_2008"]) assert.equal(identifying(s), true, s);
  for (const s of ["In 2015, 1,540 people came", "from 1998 to 2025 the figure rose", "I paid 1500000 so'm"]) assert.equal(identifying(s), false, s);
  assert.ok(validateRecord({ ...spoken("s1", 6), audio_file: "ali-karimov.webm" }).some((p) => /named after the id/.test(p)));
  assert.deepEqual(validateRecord({ ...rec("w1", 6, 6), marks: undefined }, false), [], "marks come later");
});

test("splits are random, repeatable, and even over tasks", () => {
  const records = many(80, (i) => ({ id: `w${i}`, type: "open", task: i % 2 ? "writing_task2" : "writing_task1_academic", level: "B2" }));
  const s = assignSplits(records, "x"); assert.deepEqual(s, assignSplits(records, "x")); assert.notDeepEqual(s, assignSplits(records, "y"));
  const held = s.filter((r) => r.split === "holdout"); assert.equal(held.length, 50); assert.equal(held.filter((r) => r.task === "writing_task2").length, 25);
  assert.equal(assignSplits([{ id: "a", type: "open", split: "dev" }], "x")[0].split, "dev", "never moved"); assert.deepEqual([...shuffled([1, 2, 3], "a")].sort(), [1, 2, 3]);
});

test("mentors' sheets are blind, and come back whole or not at all", () => {
  const records = [...many(12, (i) => ({ ...rec(`w${i}`, 6, 6), level: "B2", answer: i ? `Answer ${i}, "quoted"\nsecond line` : "=HYPERLINK(1)" })), ...many(3, (i) => spoken(`s${i}`, 6))].map(({ marks, ...r }) => r);
  const { sheets, key } = mentorSheets(records, ["A", "B"], "seed");
  const rows = parseCsv(sheets.A.open); assert.equal(rows.length, 12);
  assert.deepEqual(Object.keys(rows[0]).slice(0, 5), ["number", "task", "question", "material", "answer"]);
  assert.ok(!/holdout|B2|\bw\d|\bs\d/.test(Object.values(sheets).flatMap((x) => Object.values(x)).join("")), "no split, level or id");
  assert.notDeepEqual(Object.values(key.A), Object.values(key.B), "each in another order"); assert.ok(rows.some((r) => r.answer.startsWith("'=HYPERLINK")), "never a formula"); assert.ok(cell("=1").startsWith('"\'='));
  const fill = (csv, band) => parseCsv(csv).map((r) => ({ ...r, ...Object.fromEntries(Object.keys(r).filter((k) => /Response|Cohesion|Coherence|Resource|Accuracy|Pronunciation|Overall/.test(k)).map((k) => [k, band])) }));
  const both = (b = "6,5") => ({ A: [...fill(sheets.A.open, "6"), ...fill(sheets.A.speak, "6")], B: [...fill(sheets.B.open, b), ...fill(sheets.B.speak, b)] });
  const ok = addMarks(records, key, both()); assert.deepEqual(ok.problems, []); assert.deepEqual(ok.records.flatMap((r) => validateRecord(r)), []); assert.deepEqual(ok.records[3].marks.map((m) => [m.rater, m.band]), [["A", 6], ["B", 6.5]]);
  const gap = both(); gap.B[2]["Lexical Resource"] = ""; assert.ok(addMarks(records, key, gap).problems.some((p) => /Lexical Resource must be a band/.test(p)));
  const missing = both(); missing.B.pop(); assert.ok(addMarks(records, key, missing).problems.some((p) => /1 of 2 mentors/.test(p))); assert.ok(addMarks(records, key, both("6.3")).problems.length > 0);
  assert.equal(parseCsv("a;b\n1;2")[0].b, "2", "saved by a Russian Excel");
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
