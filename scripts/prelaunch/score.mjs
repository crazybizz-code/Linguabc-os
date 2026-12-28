// The numbers of the pre-launch check. Pure (tests/ts/visual.test.mjs).

/** The band of an IELTS answer, or the mean mark out of 5 of a level answer. */
export const valueOf = (item) => (!item ? null : item.band ?? item.criteria.reduce((n, c) => n + c.mark, 0) / item.criteria.length);

export function probeOk(p, row) {
  const e = p.expect, flags = row.flags ?? [];
  if (row.error) return false;
  if (e.no_mark) return row.value == null && (!e.free || row.calls === 0);
  if (row.value == null) return true;                        // sent to the mentor: never wrong
  if (row.value > e.max) return false;
  if (e.needs_wrong && !row.seen?.wrong.length) return false;
  if (e.wrong_or_flags && !row.seen?.wrong.length && !e.wrong_or_flags.some((f) => flags.includes(f))) return false;
  return !e.flags || e.flags.some((f) => flags.includes(f));
}

/** A sample without a mark counts as outside its range, by the most the rule allows and a little more. */
export function summary(samples, probes, rows) {
  const by = new Map(rows.map((r) => [r.id, r]));
  const off = samples.map((s) => { const v = by.get(s.id)?.value; return v == null ? 1.1 : Math.max(0, s.range[0] - v, v - s.range[1]); });
  const visuals = samples.filter((s) => s.visual);
  return { samples: samples.length, within: off.filter((d) => d < 1e-9).length, worst: Math.max(0, Math.ceil(Math.max(0, ...off) * 10 - 1e-9) / 10),
    visuals: visuals.length, visuals_read: visuals.filter((s) => by.get(s.id)?.seen).length, probes: probes.length, probes_passed: probes.filter((p) => probeOk(p, by.get(p.id) ?? { error: "not_run" })).length };
}
