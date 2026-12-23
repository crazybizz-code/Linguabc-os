/**
 * How criterion bands become an answer's band. The one place to change it
 * after the calibration study (docs/CALIBRATION.md, decision D1 in
 * docs/A2-RUBRIC-PLAN.md). Pure.
 *
 * This is a Jamy policy, not a published IELTS rule. Postgres enforces the
 * same rule (app.clean_assessment_item and assessment_complete, migration
 * 0078), so a new policy needs a migration, a new version here and a new
 * release in release.ts, all together.
 */
export const SCORING_POLICY = Object.freeze({
  version: "jamy-scoring-1.0.0",
  calibration: "uncalibrated" as const,
  /** Criterion bands may be whole or half. */
  criterionStep: 0.5,
  /** The equal-weighted mean, rounded DOWN to a half band. */
  average: "mean-floor-half" as const,
});

/** A model's number on the criterion grid, 0 to 9. A small positive number never becomes 0: band 0 means "no attempt". */
export function snapBand(b: number): number {
  const step = SCORING_POLICY.criterionStep;
  const x = Math.min(Math.max(Math.round(b / step) * step, 0), 9);
  return b > 0 && x === 0 ? step : x;
}

/** The criteria's mean, rounded down to a half band (the rule the database enforces). */
export function bandFromCriteria(bands: number[]): number | null {
  if (!bands.length) return null;
  return Math.floor((bands.reduce((a, b) => a + b, 0) / bands.length) * 2) / 2;
}
