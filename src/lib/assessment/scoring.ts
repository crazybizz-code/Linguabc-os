/**
 * Band arithmetic for Jamy assessments. Deterministic: the AI proposes a band
 * per criterion; every total is computed here, never taken from the model.
 *
 * Public facts this follows (ielts.org, "IELTS scoring in detail"):
 * - Writing and Speaking criteria are weighted equally; a task's score is
 *   their average.
 * - Writing Task 2 carries more weight than Task 1.
 * - An average ending in .25 rounds up to the next half band, and one ending
 *   in .75 up to the next whole band (stated for the overall score).
 *
 * Jamy policies (NOT published IELTS rules; set in POLICY, to be confirmed by
 * the Sprint A1 calibration study):
 * - Task 2 counts twice as much as Task 1 in a full Writing result.
 * - Task and section averages round the same way as the overall score.
 * - Criteria are marked in whole bands.
 * - Writing under the word minimum is flagged for the teacher; no automatic
 *   penalty is applied beyond what the criterion bands already reflect.
 * Pure module: tests in tests/ts/assessment.test.mjs.
 */
import type { CriterionKey, Rubric } from "./rubrics.ts";

export const POLICY = {
  version: "scoring-1.0.0",
  writingWeights: { task1: 1, task2: 2 },
  criterionStep: 1,
} as const;

/** Nearest half band, with .25 → .5 up and .75 → next whole (x.25 and x.75 round up). */
export function roundBand(x: number): number {
  if (!Number.isFinite(x)) throw new Error("band must be a number");
  // nearest half band; an exact tie (x.25, x.75) goes up. The epsilon keeps
  // values like 6.2499999 (float error from dividing by 3) on the right side.
  return clampBand(Math.floor(x * 2 + 0.5 + 1e-9) / 2);
}

const clampBand = (x: number) => Math.max(0, Math.min(9, x));

/** A criterion band snapped to the policy step (whole bands by default). */
export function snapCriterion(x: unknown, step: number = POLICY.criterionStep): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  if (!Number.isFinite(n)) return null;
  return clampBand(Math.round(n / step) * step);
}

export type CriterionBands = Partial<Record<CriterionKey, number | null>>;

export type TaskBand = {
  band: number | null;
  /** Criteria that were needed but missing (e.g. pronunciation without audio). */
  missing: CriterionKey[];
  /** True when the band leaves out a criterion, so it is only a partial estimate. */
  partial: boolean;
};

/**
 * One task's band: the equal-weighted average of the rubric's criteria.
 * A criterion that needs audio (pronunciation) is left out when there was no
 * audio; the result is then marked partial and has no band, so a speaking
 * score is never reported without pronunciation.
 */
export function taskBand(rubric: Rubric, bands: CriterionBands, opts: { hasAudio?: boolean } = {}): TaskBand {
  const missing: CriterionKey[] = [];
  const values: number[] = [];
  for (const c of rubric.criteria) {
    const v = bands[c.key];
    if (c.needsAudio && !opts.hasAudio) { missing.push(c.key); continue; }
    if (v == null || !Number.isFinite(v)) { missing.push(c.key); continue; }
    values.push(v);
  }
  if (missing.length > 0) return { band: null, missing, partial: true };
  return { band: roundBand(values.reduce((a, b) => a + b, 0) / values.length), missing, partial: false };
}

/** A full Writing result from both tasks, Task 2 weighted by POLICY. Null if either task has no band. */
export function writingBand(task1: number | null, task2: number | null, weights = POLICY.writingWeights): number | null {
  if (task1 == null || task2 == null) return null;
  return roundBand((task1 * weights.task1 + task2 * weights.task2) / (weights.task1 + weights.task2));
}

/** Overall from four section bands (L, R, W, S), as published. */
export function overallBand(sections: [number, number, number, number]): number {
  return roundBand(sections.reduce((a, b) => a + b, 0) / 4);
}

/** Homework score out of 100 from a band: linear, band 9 = 100. */
export function homeworkScore(band: number | null): number | null {
  return band == null ? null : Math.round((clampBand(band) * 100) / 9);
}

export const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length;
