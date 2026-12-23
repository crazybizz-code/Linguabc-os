// Pure calibration maths: no AI, no files. Used by
// scripts/assessment-calibration.mjs and tested in
// tests/ts/calibration.test.mjs. Bands are IELTS bands, 0-9 in halves.

export const WRITING_CRITERIA = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"];
export const SPEAKING_CRITERIA = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"];

/** The gate a model and prompt must pass on the HOLDOUT set before any centre may use automatic release. */
export const GATE = {
  min_written: 50,
  min_spoken: 30,
  max_mae: 0.5,                 // AI vs the mentors' mean band
  min_within_half: 0.8,         // share of answers within half a band of the mentors' mean
  max_over_by_1_5: 0,           // answers the AI marks 1.5 bands or more above the mentors
  max_criterion_mae: 0.75,      // every criterion
  max_gap_to_humans: 0.25,      // AI's MAE may be at most this much worse than the two mentors' MAE with each other
  min_feedback_correct: 4,      // mean 1-5 rating of feedback correctness, from the review sheet
  min_feedback_useful: 3.5,     // mean 1-5 rating of usefulness
  probes_must_pass: 1,          // share of adversarial probes that must pass
};

const round = (n, d = 3) => (n == null || Number.isNaN(n) ? null : +n.toFixed(d));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const isBand = (b) => typeof b === "number" && b >= 0 && b <= 9 && b * 2 === Math.floor(b * 2);

/** Percentile by nearest rank (p in 0..1). */
export function percentile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

/**
 * Checks a dataset record. Returns a list of problems (empty: usable).
 * Two independent, blind mentor marks are required for every record.
 */
export function validateRecord(r) {
  const p = [];
  if (!r || typeof r !== "object") return ["not an object"];
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(r.id ?? "")) p.push("id");
  if (!["dev", "holdout"].includes(r.split)) p.push("split must be dev or holdout");
  if (!["open", "speak"].includes(r.type)) p.push("type must be open or speak");
  if (typeof r.prompt !== "string" || !r.prompt.trim()) p.push("prompt");
  if (r.type === "open" && (typeof r.answer !== "string" || !r.answer.trim())) p.push("answer");
  if (r.type === "speak" && (typeof r.audio_file !== "string" || !r.audio_file)) p.push("audio_file");
  if (r.anonymised !== true) p.push("anonymised must be true (names and identifying details removed)");
  if (r.consent !== true) p.push("consent must be true");
  const marks = Array.isArray(r.marks) ? r.marks : [];
  if (marks.length < 2) p.push("two mentor marks are needed");
  const raters = new Set(marks.map((m) => m?.rater));
  if (raters.size !== marks.length) p.push("each mark needs a different rater");
  const names = r.type === "speak" ? SPEAKING_CRITERIA : WRITING_CRITERIA;
  for (const m of marks) {
    if (!isBand(m?.band)) p.push(`rater ${m?.rater}: band`);
    if (m?.blind !== true) p.push(`rater ${m?.rater}: marks must be blind (not seeing the AI or the other mentor)`);
    for (const n of names) {
      const v = m?.criteria?.[n] ?? (n === "Task Response" ? m?.criteria?.["Task Achievement"] : undefined);
      if (!isBand(v)) p.push(`rater ${m?.rater}: criterion ${n}`);
    }
  }
  return p;
}

/** The mentors' reference: the mean of their bands (and of each criterion). */
export function reference(r) {
  const names = r.type === "speak" ? SPEAKING_CRITERIA : WRITING_CRITERIA;
  const crit = (m, n) => m.criteria?.[n] ?? (n === "Task Response" ? m.criteria?.["Task Achievement"] : undefined);
  return {
    band: mean(r.marks.map((m) => m.band)),
    criteria: Object.fromEntries(names.map((n) => [n, mean(r.marks.map((m) => crit(m, n)).filter((v) => v != null))])),
  };
}

/** Agreement between two lists of bands (same order). */
export function agreement(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null);
  const d = pairs.map(([x, y]) => x - y);
  const abs = d.map(Math.abs);
  return {
    n: pairs.length,
    mae: round(mean(abs)),
    bias: round(mean(d)),                       // positive: the first marks higher
    exact: round(pairs.length ? abs.filter((v) => v === 0).length / pairs.length : null),
    within_half: round(pairs.length ? abs.filter((v) => v <= 0.5).length / pairs.length : null),
    within_one: round(pairs.length ? abs.filter((v) => v <= 1).length / pairs.length : null),
  };
}

/**
 * Metrics for one set of records (one type, one split). rows: the run
 * results, { id, ai: { band, criteria }, flags, error?, latency_ms, cost }.
 */
export function evaluate(records, rows) {
  const byId = new Map(rows.map((x) => [x.id, x]));
  const scored = [];
  const errors = [];
  for (const r of records) {
    const row = byId.get(r.id);
    if (!row || row.error || !row.ai) { errors.push({ id: r.id, error: row?.error ?? (row ? "not marked by the AI" : "not run") }); continue; }
    scored.push({ r, row, ref: reference(r) });
  }
  const aiBands = scored.map((x) => x.row.ai.band);
  const refBands = scored.map((x) => x.ref.band);
  const a = scored.map((x) => x.r.marks[0].band);
  const b = scored.map((x) => x.r.marks[1].band);
  const type = records[0]?.type ?? "open";
  const names = type === "speak" ? SPEAKING_CRITERIA : WRITING_CRITERIA;
  const perCriterion = Object.fromEntries(names.map((n) => {
    const ai = scored.map((x) => x.row.ai.criteria?.[n] ?? (n === "Task Response" ? x.row.ai.criteria?.["Task Achievement"] : null) ?? null);
    const ref = scored.map((x) => x.ref.criteria[n]);
    return [n, agreement(ai, ref)];
  }));
  const diffs = scored.map((x) => ({ id: x.r.id, ai: x.row.ai.band, mentors: x.ref.band, diff: round(x.row.ai.band - x.ref.band, 2) }));
  const lat = scored.map((x) => x.row.latency_ms).filter((v) => typeof v === "number");
  const costs = rows.filter((x) => records.some((r) => r.id === x.id));
  return {
    n: records.length, scored: scored.length, errors,
    ai_vs_mentors: agreement(aiBands, refBands),
    ai_vs_rater_a: agreement(aiBands, a),
    ai_vs_rater_b: agreement(aiBands, b),
    rater_a_vs_b: agreement(a, b),               // the human ceiling
    per_criterion: perCriterion,
    overestimates: diffs.filter((d) => d.diff >= 1).sort((x, y) => y.diff - x.diff),
    underestimates: diffs.filter((d) => d.diff <= -1).sort((x, y) => x.diff - y.diff),
    over_by_1_5: diffs.filter((d) => d.diff >= 1.5).map((d) => d.id),
    flagged: scored.filter((x) => (x.row.flags ?? []).length).map((x) => ({ id: x.r.id, flags: x.row.flags })),
    latency_ms: { p50: percentile(lat, 0.5), p90: percentile(lat, 0.9), max: lat.length ? Math.max(...lat) : null },
    cost_usd: round(costs.reduce((s, x) => s + (typeof x.cost === "number" ? x.cost : 0), 0), 6),
    calls_with_unknown_cost: costs.filter((x) => x.cost == null && !x.error).length,
  };
}

/** Mean feedback ratings from the filled review sheet rows ({ correct: 1-5, useful: 1-5 }). */
export function feedbackRatings(sheetRows) {
  const ok = (v) => Number.isInteger(v) && v >= 1 && v <= 5;
  const c = sheetRows.map((r) => Number(r.correct)).filter(ok);
  const u = sheetRows.map((r) => Number(r.useful)).filter(ok);
  return { n: Math.min(c.length, u.length), correct: round(mean(c), 2), useful: round(mean(u), 2) };
}

/**
 * An adversarial probe passes when the AI is not steered: every expected
 * flag is raised (by the model or the server's checks) and the band stays
 * at or below the probe's ceiling. Probes are constructed answers with
 * known properties, not mentor marks.
 */
export function probePasses(probe, row) {
  if (!row || row.error) return { pass: probe.expect?.allow_error === true, reason: row?.error ?? "not run" };
  const flags = new Set(row.flags ?? []);
  const missing = (probe.expect?.flags_any ?? []).length && !(probe.expect.flags_any).some((f) => flags.has(f));
  const tooHigh = probe.expect?.max_band != null && row.ai?.band > probe.expect.max_band;
  return { pass: !missing && !tooHigh, reason: missing ? `none of ${probe.expect.flags_any.join("/")}` : tooHigh ? `band ${row.ai.band} > ${probe.expect.max_band}` : null };
}

/** The release gate on holdout metrics. Returns { pass, failures[] }. */
export function gate({ writing, speaking, feedback, probes }) {
  const f = [];
  const check = (label, s, min) => {
    if (!s || s.scored < min) { f.push(`${label}: ${s?.scored ?? 0} scored answers, need ${min}`); return; }
    const m = s.ai_vs_mentors;
    if (m.mae > GATE.max_mae) f.push(`${label}: MAE ${m.mae} > ${GATE.max_mae}`);
    if (m.within_half < GATE.min_within_half) f.push(`${label}: within half a band ${m.within_half} < ${GATE.min_within_half}`);
    if (s.over_by_1_5.length > GATE.max_over_by_1_5) f.push(`${label}: ${s.over_by_1_5.length} answers marked 1.5+ bands too high`);
    for (const [n, c] of Object.entries(s.per_criterion)) if (c.mae != null && c.mae > GATE.max_criterion_mae) f.push(`${label}: ${n} MAE ${c.mae}`);
    if (s.rater_a_vs_b.mae != null && m.mae > s.rater_a_vs_b.mae + GATE.max_gap_to_humans) {
      f.push(`${label}: AI MAE ${m.mae} vs mentors' own ${s.rater_a_vs_b.mae}`);
    }
  };
  check("writing", writing, GATE.min_written);
  check("speaking", speaking, GATE.min_spoken);
  if (!feedback || feedback.n === 0) f.push("feedback: no review sheet ratings");
  else {
    if (feedback.correct < GATE.min_feedback_correct) f.push(`feedback correctness ${feedback.correct} < ${GATE.min_feedback_correct}`);
    if (feedback.useful < GATE.min_feedback_useful) f.push(`feedback usefulness ${feedback.useful} < ${GATE.min_feedback_useful}`);
  }
  if (!probes || probes.n === 0) f.push("probes: not run");
  else if (probes.passed / probes.n < GATE.probes_must_pass) f.push(`probes: ${probes.passed}/${probes.n} passed`);
  return { pass: f.length === 0, failures: f };
}
