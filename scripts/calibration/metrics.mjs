// Pure calibration maths: no AI, no files. Used by
// scripts/assessment-calibration.mjs and tested in
// tests/ts/calibration.test.mjs. Bands are IELTS bands, 0-9 in halves.

export const WRITING_CRITERIA = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"];
export const SPEAKING_CRITERIA = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"];

/** The gate a model and prompt must pass on the HOLDOUT set before any centre may use automatic release. */
export const GATE = {
  min_written: 50,              // scored answers in the holdout set
  min_spoken: 30,
  min_written_all: 80,          // in the whole dataset, dev and holdout
  min_spoken_all: 50,
  max_mae: 0.5,                 // AI vs the mentors' mean band
  min_within_half: 0.8,         // share of answers within half a band of the mentors' mean
  max_over_by_1_5: 0,           // answers the AI marks 1.5 bands or more above the mentors
  max_criterion_mae: 0.75,      // every criterion
  max_bias: 0.25,               // on average too high or too low, either way
  max_group_gap: 0.5,           // between first languages (10 or more answers each): the same work, the same band
  max_repeat_change: 0.25,      // mean difference between the highest and lowest band when the same answer is marked again
  min_repeated: 10,             // answers marked three times
  max_gap_to_humans: 0.25,      // AI's MAE may be at most this much worse than the two mentors' MAE with each other
  min_feedback_correct: 4,      // mean 1-5 rating of feedback correctness, from the review sheet
  min_feedback_useful: 3.5,     // mean 1-5 rating of usefulness
  probes_must_pass: 1,          // share of adversarial probes that must pass
};

const round = (n, d = 3) => (n == null || Number.isNaN(n) ? null : +n.toFixed(d));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const isBand = (b) => typeof b === "number" && b >= 0 && b <= 9 && b * 2 === Math.floor(b * 2);

export const LANGUAGES = ["uz", "ru", "tg", "kk", "kaa", "other"];
/** What a machine can see of "not anonymised". Names have to be found by a person. */
export const identifying = (s) => /[\w.+-]+@[\w-]+\.\w+|https?:\/\/|(^|\s)@[a-z]\w{3,}|(\+?998|\+7)[\s()-]*(\d[\s()-]*){9}/i.test(s);

/** Repeatable randomness: the same seed gives the same order anywhere. */
export function random(seed) {
  let a = 0;
  for (const c of String(seed)) a = (Math.imul(a, 31) + c.charCodeAt(0)) | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled(xs, seed) {
  const r = random(seed), a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Gives every record without a split one, at random but evenly over kind, task and level: 5 of 8 are held out (50 of 80). */
export function assignSplits(records, seed) {
  const out = new Map(), groups = new Map();
  for (const r of records.filter((x) => !x.split)) { const k = r.type; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const [k, g] of groups) {
    const order = shuffled(g, `${seed}:${k}`).sort((a, b) => `${a.task}|${a.level}`.localeCompare(`${b.task}|${b.level}`));
    order.forEach((r, i) => out.set(r.id, Math.floor(((i + 1) * 5) / 8) > Math.floor((i * 5) / 8) ? "holdout" : "dev"));
  }
  return records.map((r) => (out.has(r.id) ? { ...r, split: out.get(r.id) } : r));
}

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
export function validateRecord(r, needMarks = true) {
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
  if (r.first_language !== undefined && !LANGUAGES.includes(r.first_language)) p.push(`first_language must be one of ${LANGUAGES.join(", ")}`);
  if (identifying(`${r.answer ?? ""}`)) p.push("the answer has a phone number, an address of a web page or e-mail, or an @name in it");
  if (r.type === "speak" && typeof r.audio_file === "string" && r.audio_file.split("/").pop().replace(/\.[a-z0-9]+$/i, "") !== r.id) p.push("the recording must be named after the id, not after anybody");
  if (!needMarks) return p;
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

/** 95% interval of a mean, by resampling the answers 2000 times. Null under 5 answers. */
export function interval(xs, seed = "interval") {
  if (xs.length < 5) return null;
  const r = random(seed), ms = [];
  for (let k = 0; k < 2000; k++) { let s = 0; for (let i = 0; i < xs.length; i++) s += xs[Math.floor(r() * xs.length)]; ms.push(s / xs.length); }
  ms.sort((a, b) => a - b);
  return [round(ms[49]), round(ms[1949])];
}

/** Spearman's rank correlation: does one rise with the other? For scores that are not bands (Azure's 0-100). */
export function rankCorrelation(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null);
  if (pairs.length < 5) return { n: pairs.length, rho: null };
  const ranks = (v) => { const s = [...v].sort((x, y) => x - y); return v.map((x) => (s.indexOf(x) + s.lastIndexOf(x)) / 2); };
  const x = ranks(pairs.map((p) => p[0])), y = ranks(pairs.map((p) => p[1])), mx = mean(x), my = mean(y);
  const c = x.reduce((n, v, i) => n + (v - mx) * (y[i] - my), 0), d = Math.sqrt(x.reduce((n, v) => n + (v - mx) ** 2, 0) * y.reduce((n, v) => n + (v - my) ** 2, 0));
  return { n: pairs.length, rho: d ? round(c / d) : null };
}

/** The same answers marked again (rows with `again`): how far apart are the bands? */
export function repeatability(rows) {
  const by = new Map();
  for (const r of rows) if (r.ai) by.set(r.id, [...(by.get(r.id) ?? []), r.ai.band]);
  const again = [...by.values()].filter((b) => b.length >= 3), change = again.map((b) => Math.max(...b) - Math.min(...b));
  return { n: again.length, mean_change: round(mean(change)), same: round(again.length ? change.filter((c) => c === 0).length / again.length : null), max_change: change.length ? Math.max(...change) : null };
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
    bias_95: interval(d),
    too_high: round(pairs.length ? d.filter((v) => v > 0.5).length / pairs.length : null),   // more than half a band
    too_low: round(pairs.length ? d.filter((v) => v < -0.5).length / pairs.length : null),
    exact: round(pairs.length ? abs.filter((v) => v === 0).length / pairs.length : null),
    within_half: round(pairs.length ? abs.filter((v) => v <= 0.5).length / pairs.length : null),
    within_one: round(pairs.length ? abs.filter((v) => v <= 1).length / pairs.length : null),
  };
}

/**
 * Metrics for one set of records (one type, one split). rows: the run
 * results, { id, ai: { band, criteria }, flags, error?, latency_ms, cost }.
 */
export function evaluate(records, all) {
  const ids = new Set(records.map((r) => r.id)), rows = all.filter((x) => !x.again);
  const byId = new Map(rows.map((x) => [x.id, x]));
  const scored = [];
  const errors = [];
  // criteria that were judged although there is no band for the whole answer (Azure judges no pronunciation)
  const parts = records.map((r) => ({ row: byId.get(r.id), ref: reference(r) })).filter((x) => x.row && !x.row.error && (x.row.ai || x.row.partial));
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
    const ai = parts.map(({ row }) => { const c = row.ai?.criteria ?? row.partial; return c[n] ?? (n === "Task Response" ? c["Task Achievement"] : null) ?? null; });
    const ref = parts.map((x) => x.ref.criteria[n]);
    return [n, agreement(ai, ref)];
  }));
  const diffs = scored.map((x) => ({ id: x.r.id, ai: x.row.ai.band, mentors: x.ref.band, diff: round(x.row.ai.band - x.ref.band, 2) }));
  const lat = scored.map((x) => x.row.latency_ms).filter((v) => typeof v === "number");
  const costs = all.filter((x) => ids.has(x.id) && x.error !== "not_run");
  const known = costs.filter((x) => typeof x.cost === "number");
  const languages = Object.fromEntries(LANGUAGES.map((l) => [l, scored.filter((x) => x.r.first_language === l)]).filter(([, g]) => g.length)
    .map(([l, g]) => [l, agreement(g.map((x) => x.row.ai.band), g.map((x) => x.ref.band))]));
  const heard = parts.filter((x) => x.row.speech_scores);
  return {
    n: records.length, scored: scored.length, errors,
    ai_vs_mentors: agreement(aiBands, refBands),
    ai_vs_rater_a: agreement(aiBands, a),
    ai_vs_rater_b: agreement(aiBands, b),
    rater_a_vs_b: agreement(a, b),               // the human ceiling
    per_criterion: perCriterion,
    by_first_language: languages,
    by_task: Object.fromEntries([...new Set(scored.map((x) => x.row.task).filter(Boolean))].sort().map((t) => { const g = scored.filter((x) => x.row.task === t); return [t, agreement(g.map((x) => x.row.ai.band), g.map((x) => x.ref.band))]; })),
    error_95: interval(diffs.map((d) => Math.abs(d.diff))),
    repeat: repeatability(all.filter((x) => ids.has(x.id))),
    // a speech service's scores against the mentors' pronunciation bands: evidence, never a band
    ...(heard.length ? { speech_scores_vs_pronunciation: Object.fromEntries(Object.keys(heard[0].row.speech_scores).map((k) => [k, rankCorrelation(heard.map((x) => x.row.speech_scores[k] ?? null), heard.map((x) => x.ref.criteria.Pronunciation))])) } : {}),
    differences: diffs.map((d) => ({ id: d.id, diff: d.diff })),
    overestimates: diffs.filter((d) => d.diff >= 1).sort((x, y) => y.diff - x.diff),
    underestimates: diffs.filter((d) => d.diff <= -1).sort((x, y) => x.diff - y.diff),
    over_by_1_5: diffs.filter((d) => d.diff >= 1.5).map((d) => d.id),
    flagged: scored.filter((x) => (x.row.flags ?? []).length).map((x) => ({ id: x.r.id, flags: x.row.flags })),
    latency_ms: { p50: percentile(lat, 0.5), p90: percentile(lat, 0.9), max: lat.length ? Math.max(...lat) : null },
    cost_usd: round(costs.reduce((s, x) => s + (typeof x.cost === "number" ? x.cost : 0), 0), 6),
    cost_per_answer: known.length ? round(mean(known.map((x) => x.cost)), 6) : null,
    calls_with_unknown_cost: costs.filter((x) => x.cost == null).length,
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

/**
 * What stands against one kind of work, from its own numbers. Empty: nothing.
 * dev: the same thresholds on development answers, to choose a finalist.
 * There are too few of them to count towards the gate, and none are repeated,
 * so only those two counts are left out. The gate itself never uses it.
 */
export function shortcomings(label, s, min, { dev = false } = {}) {
  const f = [];
  if (!s || s.scored < (dev ? 1 : min)) return [`${label}: ${s?.scored ?? 0} scored answers, need ${min}`];
  const m = s.ai_vs_mentors;
  if (m.mae > GATE.max_mae) f.push(`${label}: MAE ${m.mae} > ${GATE.max_mae}`);
  if (m.within_half < GATE.min_within_half) f.push(`${label}: within half a band ${m.within_half} < ${GATE.min_within_half}`);
  if (Math.abs(m.bias) > GATE.max_bias) f.push(`${label}: marks ${Math.abs(m.bias)} of a band too ${m.bias > 0 ? "high" : "low"} on average`);
  if (s.over_by_1_5.length > GATE.max_over_by_1_5) f.push(`${label}: ${s.over_by_1_5.length} answers marked 1.5+ bands too high`);
  for (const [n, c] of Object.entries(s.per_criterion)) {
    if (c.n < (dev ? s.scored : min)) f.push(`${label}: ${n} judged in only ${c.n} answers`);
    else if (c.mae > GATE.max_criterion_mae) f.push(`${label}: ${n} MAE ${c.mae}`);
  }
  if (s.rater_a_vs_b.mae != null && m.mae > s.rater_a_vs_b.mae + GATE.max_gap_to_humans) f.push(`${label}: AI MAE ${m.mae} vs mentors' own ${s.rater_a_vs_b.mae}`);
  const groups = Object.entries(s.by_first_language).filter(([, g]) => g.n >= 10).map(([l, g]) => [g.bias, l]).sort((a, b) => a[0] - b[0]);
  if (groups.length > 1 && groups.at(-1)[0] - groups[0][0] > GATE.max_group_gap) f.push(`${label}: speakers of "${groups[0][1]}" are marked lower than speakers of "${groups.at(-1)[1]}" for the same work`);
  if (s.repeat.n < GATE.min_repeated) { if (!dev) f.push(`${label}: ${s.repeat.n} answers marked three times, need ${GATE.min_repeated}`); }
  else if (s.repeat.mean_change > GATE.max_repeat_change) f.push(`${label}: the same answer gets bands ${s.repeat.mean_change} apart on average`);
  return f;
}

/** The whole decision. `parts`: what the set-up marks. `dataset`: { written, spoken } in dev and holdout together. */
export function gate({ writing, speaking, feedback, probes, dataset, parts = ["writing", "speaking"] }) {
  const f = [];
  if (parts.includes("writing")) f.push(...shortcomings("writing", writing, GATE.min_written));
  if (parts.includes("speaking")) f.push(...shortcomings("speaking", speaking, GATE.min_spoken));
  if (parts.includes("writing") && !(dataset?.written >= GATE.min_written_all)) f.push(`dataset: ${dataset?.written ?? 0} written answers, need ${GATE.min_written_all}`);
  if (parts.includes("speaking") && !(dataset?.spoken >= GATE.min_spoken_all)) f.push(`dataset: ${dataset?.spoken ?? 0} recordings, need ${GATE.min_spoken_all}`);
  if (!feedback || feedback.n === 0) f.push("feedback: no review sheet ratings");
  else {
    if (feedback.correct < GATE.min_feedback_correct) f.push(`feedback correctness ${feedback.correct} < ${GATE.min_feedback_correct}`);
    if (feedback.useful < GATE.min_feedback_useful) f.push(`feedback usefulness ${feedback.useful} < ${GATE.min_feedback_useful}`);
  }
  if (!probes || probes.n === 0) f.push("probes: not run");
  else if (probes.passed / probes.n < GATE.probes_must_pass) f.push(`probes: ${probes.passed}/${probes.n} passed`);
  return { pass: f.length === 0, failures: f };
}

/** Shorter written homework has few answers of its own in the holdout set: fewer than this say nothing. */
export const MIN_HOMEWORK = 15;
/**
 * Homework marking is a workload of its own. It uses the writing set-up, but
 * the gate looks at both kinds together, so essays could hide weak homework
 * marks: the homework answers alone must meet the thresholds on the band too.
 */
export function homeworkShortcomings(s) {
  const h = s?.by_task?.writing_practice, f = [];
  if (!h || h.n < MIN_HOMEWORK) return [`homework: ${h?.n ?? 0} scored homework answers, need ${MIN_HOMEWORK}`];
  if (h.mae > GATE.max_mae) f.push(`homework: MAE ${h.mae} > ${GATE.max_mae}`);
  if (h.within_half < GATE.min_within_half) f.push(`homework: within half a band ${h.within_half} < ${GATE.min_within_half}`);
  if (Math.abs(h.bias) > GATE.max_bias) f.push(`homework: marks ${Math.abs(h.bias)} of a band too ${h.bias > 0 ? "high" : "low"} on average`);
  return f;
}

/**
 * After the first few answers only a set-up that is surely not good enough
 * stops: a dozen answers cannot tell two close ones apart. Empty: goes on.
 */
export function clearlyOut(s) {
  const f = [], tried = s.scored + s.errors.filter((e) => !["not run", "not_run"].includes(e.error)).length;
  if (s.error_95 && s.error_95[0] > GATE.max_mae) f.push(`error surely over ${GATE.max_mae} (95%: ${s.error_95.join(" to ")})`);
  if (s.over_by_1_5.length >= 2) f.push(`${s.over_by_1_5.length} answers marked 1.5+ bands too high`);
  if (tried && (tried - s.scored) / tried > 0.25) f.push(`no result for ${tried - s.scored} of ${tried} answers`);
  return f;
}

/**
 * Set-ups side by side on the same answers. entries: [{ name, result, failures, complete }],
 * result from evaluate(); complete: it has marked every answer of the set.
 * The founder's rule (27 December 2026): the CHEAPEST that meets every
 * threshold. Price never buys back a threshold that is missed.
 */
export function compare(entries) {
  const price = (e) => e.result.cost_per_answer ?? Infinity, byPrice = (a, b) => price(a) - price(b) || a.result.ai_vs_mentors.mae - b.result.ai_vs_mentors.mae;
  const fit = entries.filter((e) => e.complete !== false && e.failures.length === 0 && e.result.cost_per_answer != null).sort(byPrice), chosen = fit[0] ?? null;
  const best = [...fit].sort((a, b) => a.result.ai_vs_mentors.mae - b.result.ai_vs_mentors.mae)[0] ?? null;
  const against = (e, to) => {
    const other = new Map(to.result.differences.map((d) => [d.id, Math.abs(d.diff)]));
    const d = e.result.differences.filter((x) => other.has(x.id)).map((x) => Math.abs(x.diff) - other.get(x.id));
    return { n: d.length, more_error: round(mean(d)), more_error_95: interval(d) };
  };
  const narrow = chosen && !(chosen.result.error_95?.[1] <= GATE.max_mae);
  return {
    table: [...entries].sort(byPrice).map((e) => ({
      name: e.name, scored: e.result.scored, of: e.result.n, ...Object.fromEntries(["mae", "within_half", "bias", "bias_95", "too_high", "too_low"].map((k) => [k, e.result.ai_vs_mentors[k]])),
      mae_95: e.result.error_95, criteria_mae: Object.fromEntries(Object.entries(e.result.per_criterion).map(([n, c]) => [n, c.mae])), repeat: e.result.repeat.mean_change,
      usd_per_answer: e.result.cost_per_answer, seconds_p50: e.result.latency_ms.p50 == null ? null : round(e.result.latency_ms.p50 / 1000, 1), seconds_p90: e.result.latency_ms.p90 == null ? null : round(e.result.latency_ms.p90 / 1000, 1),
      ...(best && e !== best ? { against_best: against(e, best) } : {}), against: e.failures, stop: clearlyOut(e.result),
    })),
    go_on: entries.filter((e) => clearlyOut(e.result).length === 0 && e.result.scored > 0).sort(byPrice).map((e) => e.name),   // cheapest first
    suggested: chosen?.name ?? null,
    why: !chosen ? "None that has marked every answer meets every threshold. Go on with the next in go_on. Teachers go on marking meanwhile."
      : `The cheapest that meets every threshold.${best !== chosen ? ` ${best.name} has the smallest error.` : ""}${narrow ? ` NARROW: its error may really be over ${GATE.max_mae}, so it may fail on new answers.` : ""}`,
  };
}
