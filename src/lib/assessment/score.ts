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
export { bandFromCriteria } from "./policy.ts";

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

/** a / b, rounded half up, for whole numbers that are not negative. The database divides once at the end as well, so both round the same number. */
export const ratio = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));

/** A band (0-9) as a percentage, rounded to 2 places like app.band_percent. */
export const bandPercent = (band: number) => ratio(Math.round(Math.min(Math.max(band, 0), 9) * 2) * 10000, 18) / 100;

/** Whole hundredths all the way: percentages have 2 places, so nothing is lost before the one division (app.assessment_score, 0111). */
export function finalScore(i: ScoreInput): number | null {
  const st = i.subjective.reduce((n, q) => n + q.marks, 0);
  const se = i.subjective.reduce((n, q) => n + q.marks * Math.round(Math.min(Math.max(q.percent ?? 0, 0), 100) * 100), 0);   // ten-thousandths of a mark
  const ot = i.objectiveTotal, oe = i.objectiveEarned;
  if (ot + st === 0) return null;
  if (i.objectiveWeight == null || ot === 0 || st === 0) return ratio(oe * 10000 + se, ot + st) / 100;
  const w = i.objectiveWeight;
  return ratio(w * oe * 10000 * st + (100 - w) * se * ot, 100 * ot * st) / 100;
}
