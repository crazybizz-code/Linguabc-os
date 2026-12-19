/**
 * The final homework percentage, as the database computes it
 * (app.assessment_score, migration 0078). Postgres is the authority; this
 * mirror only previews a score in the mentor's screen and is tested against
 * the same cases as the SQL.
 *
 * - Objective questions earn their marks from the answer key.
 * - Written and spoken questions are worth their `marks` (1-100, default
 *   10), earned in proportion to their band (band / 9).
 * - With no weight, or when only one kind of question exists, the score is
 *   the share of all marks earned. With a weight W, it is W% objective and
 *   (100 - W)% written and spoken.
 */
export type ScoreInput = {
  objectiveEarned: number;
  objectiveTotal: number;
  subjective: { marks: number; percent: number | null }[];
  objectiveWeight: number | null;
};

export const DEFAULT_SUBJECTIVE_MARKS = 10;

/** A question's maximum marks, as app.subjective_marks reads them. */
export function subjectiveMarks(marks: unknown): number {
  const n = typeof marks === "number" ? marks : typeof marks === "string" && /^\d{1,3}$/.test(marks) ? Number(marks) : NaN;
  return Number.isInteger(n) ? Math.min(Math.max(n, 1), 100) : DEFAULT_SUBJECTIVE_MARKS;
}

/** A band (0-9) as a percentage, rounded to 2 places like app.band_percent. */
export const bandPercent = (band: number) => round2((Math.min(Math.max(band, 0), 9) / 9) * 100);

/** The criteria's mean, rounded down to a half band (the rule the database enforces). */
export function bandFromCriteria(bands: number[]): number | null {
  if (!bands.length) return null;
  return Math.floor((bands.reduce((a, b) => a + b, 0) / bands.length) * 2) / 2;
}

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function finalScore(i: ScoreInput): number | null {
  const st = i.subjective.reduce((n, q) => n + q.marks, 0);
  const se = i.subjective.reduce((n, q) => n + (q.marks * Math.min(Math.max(q.percent ?? 0, 0), 100)) / 100, 0);
  const ot = i.objectiveTotal, oe = i.objectiveEarned;
  if (ot + st === 0) return null;
  if (i.objectiveWeight == null || ot === 0 || st === 0) return round2((100 * (oe + se)) / (ot + st));
  const w = i.objectiveWeight;
  return round2((w * ((100 * oe) / ot)) / 100 + ((100 - w) * ((100 * se) / st)) / 100);
}
