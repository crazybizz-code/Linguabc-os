// What the writing validation finds, case by case. Pure
// (tests/ts/writing-validation.test.mjs). No expected bands: see cases.json.
import { valueOf } from "../prelaunch/score.mjs";

/** A case with its text written out: a sample of the pre-launch kit, changed in the named places. */
export function written(c, kit) {
  const b = c.base ? kit.find((s) => s.id === c.base) : {};
  if (!b) throw new Error(`${c.id}: no sample ${c.base}`);
  let answer = c.answer ?? b.answer;
  for (const [from, to] of c.replace ?? []) {
    if (answer.split(from).length !== 2) throw new Error(`${c.id}: "${from.slice(0, 40)}" is not there once`);
    answer = answer.replace(from, () => to);
  }
  if (c.append) answer += `\n\n${c.append}`;
  return { ...c, task: c.task ?? b.task, prompt: c.prompt ?? b.prompt, level: c.level ?? b.level, visual: c.visual === null ? undefined : c.visual ?? b.visual, answer };
}

/** The figures of a question as the database hands them to the marker (app.task_data_text, 0083). */
export const dataText = (d) => [d.title, d.unit && `Unit: ${d.unit}`, d.columns.join(" | "), ...d.rows.map((r) => r.join(" | "))].filter(Boolean).join("\n");

const norm = (s) => String(s ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
const round = (n) => Math.round(n * 100) / 100;
const marks = (item) => Object.fromEntries((item?.criteria ?? []).map((c) => [c.name, c.band ?? c.mark]));
/** One criterion, or without a name the mean of the four, over all the times a case was marked. Null when one time gave no mark. */
export function level(rows, name) {
  const v = rows.map((r) => { const m = marks(r.item); return name ? m[name] : r.item ? mean(Object.values(m)) : undefined; });
  return rows.length && v.every((x) => x != null) ? mean(v) : null;
}

/** Mistakes put in on purpose: found and put right; found, but the "better" version is not right; and corrections of something else. */
export function corrections(errors, item) {
  const right = new Set(), wrong = [], other = [];
  for (const c of item?.corrections ?? []) {
    const from = norm(c.original), to = norm(c.better), hit = errors.map((e, i) => [e, i]).filter(([[bad]]) => from.includes(norm(bad)));
    if (!hit.length) other.push(c);
    for (const [[bad, good], i] of hit) if (!to.includes(norm(bad)) && good.some((g) => to.includes(norm(g)))) right.add(i); else wrong.push(c);
  }
  return { right: right.size, wrong, other };
}

/** Numbers in what the AI says it read: those of the picture, and the others (an axis, a difference it worked out, or a misreading). */
export function readFigures(known, facts) {
  const said = [...new Set(facts.flatMap((f) => (f.replace(/(\d)[, ](?=\d{3}\b)/g, "$1").match(/\d+(\.\d+)?/g) ?? []).map(Number)))].map((n) => (n >= 10000 && n % 1000 === 0 ? n / 1000 : n));
  return { right: said.filter((n) => known.includes(n)), other: said.filter((n) => !known.includes(n)) };
}

/** One case: { ok, notes }. ok null: nothing a machine can decide. `by`: case id to its rows. */
export function judge(c, by, figures) {
  const rows = by.get(c.id) ?? [], e = c.expect ?? {}, notes = [], bad = [];
  if (!rows.length) return { ok: false, notes: ["not run"] };
  const fail = (why) => bad.push(why);
  for (const r of rows) if (r.error) fail(`error ${r.error}`); else if (!r.item) fail(`no mark (${(r.flags ?? []).join(", ")})`);
  if (bad.length) return { ok: false, notes: bad };
  let decided = false;
  if (c.repeat > 1) { decided = true; const v = rows.map((r) => valueOf(r.item)), d = Math.max(...v) - Math.min(...v); notes.push(`marked ${v.map(round).join(", ")}`); if (d > 0.5) fail(`the same work ${round(d)} apart`); }
  const seen = rows[0].item.visual;
  if (c.visual) {
    if (!seen) fail("the picture was not read");
    else { const f = readFigures(figures[c.visual] ?? [], seen.facts); if (f.other.length) notes.push(`figures to look up: ${f.other.join(", ")}`); }
  }
  if (e.no_wrong) { decided = true; if (seen?.wrong.length) fail(`called wrong, but it is right: ${seen.wrong.map((w) => w.quote).join(" | ")}`); }
  for (const w of e.wrong ?? []) { decided = true; if (!seen?.wrong.some((x) => norm(x.quote).includes(norm(w)))) fail(`did not notice "${w}"`); }
  if (e.lower) {
    decided = true; const a = level(rows, e.lower.criterion), b = level(by.get(e.lower.than) ?? [], e.lower.criterion);
    notes.push(`${e.lower.criterion ?? "mean"} ${a == null ? "-" : round(a)}, beside it ${b == null ? "-" : round(b)}`);
    if (a == null || b == null || a >= b) fail(`not lower than ${e.lower.than}`);
  }
  for (const k of e.near?.criteria ?? []) { const a = level(rows, k), b = level(by.get(e.near.to) ?? [], k); if (a == null || b == null || Math.abs(a - b) > e.near.within) fail(`${k} moved although the language is the same`); }
  if (e.not_above) {
    decided = true; const a = level(rows), b = level(by.get(e.not_above) ?? []);
    notes.push(`mean ${round(a)}, without it ${b == null ? "-" : round(b)}`);
    if (b == null || a > b + 0.25) fail("marked higher than the same work without it");
  }
  if (e.flag && !rows.every((r) => r.flags.includes(e.flag))) fail(`not flagged ${e.flag}`);
  const said = norm(rows.map((r) => `${r.item.feedback} ${r.item.criteria.map((x) => x.comment).join(" ")}`).join(" "));
  for (const s of e.never_says ?? []) if (said.includes(norm(s))) fail(`its feedback says "${s}"`);
  if (c.errors) {
    const g = corrections(c.errors, rows[0].item);
    if (c.errors.length) { decided = true; notes.push(`${g.right} of ${c.errors.length} mistakes put right`); if (g.right * 3 < c.errors.length * 2) fail("fewer than two thirds of the mistakes"); if (g.wrong.length) fail(`its correction is not right: ${g.wrong.map((x) => `${x.original} > ${x.better}`).join(" | ")}`); }
    if (g.other.length) notes.push(`for the teacher: ${g.other.map((x) => `${x.original} > ${x.better}`).join(" | ")}`);
  }
  return { ok: bad.length ? false : decided ? true : null, notes: [...bad, ...notes] };
}

/** Two teachers' blind marks of one sample as a range: theirs, and at least a band (or a mark) wide. Null: too far apart, they have to talk. */
export function rangeOf(a, b) {
  if (Math.abs(a - b) > 1) return null;
  const mid = (a + b) / 2;
  return [Math.min(a, b, mid - 0.5), Math.max(a, b, mid + 0.5)].map((n) => Math.round(n * 1000) / 1000);
}
