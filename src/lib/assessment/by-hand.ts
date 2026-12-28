/**
 * IELTS work marked by a mentor, criterion by criterion: the same criteria,
 * the same averages and the same percentages as an AI result
 * (app.exam_estimate, app.band_percent). The database checks the marks and
 * works out the band again (app.hand_items, app.items_band, 0101). Pure.
 */
import type { Question } from "../questions.ts";
import { bandFromCriteria } from "./policy.ts";
import { rubricFor } from "./rubrics.ts";
import { bandPercent, finalScore, subjectiveMarks } from "./score.ts";
import { authoredTask, hasCriteria, speakingIsWhole, TASK_LABEL } from "./tasks.ts";
import type { AssessmentItem } from "./view.ts";

/** All the speaking of a homework is marked once, as an examiner does. No question id can be this. */
export const ALL_SPEAKING = ":speaking";
/** `weight`: for the band, where writing Task 2 counts twice. `marks`: for the score, as the author set them. */
export type HandPart = { key: string; label: string; criteria: string[]; weight: number; marks: number };
/** "part key:criterion" to a band. */
export type HandBands = Record<string, number | undefined>;
export type HandItems = Record<string, { criteria: { name: string; band: number }[]; feedback?: string }>;

const names = (task: Parameters<typeof rubricFor>[0]) => rubricFor(task).criteria.map((c) => c.name);

/** Each written IELTS task has its own four criteria; speaking has four for all of it. */
export function handParts(course: string | null | undefined, questions: Question[]): HandPart[] {
  const mine = questions.filter((q) => hasCriteria(course, q));
  const speaking = mine.filter((q) => q.type === "speak");
  return [
    ...mine.filter((q) => q.type === "open").map((q) => { const task = authoredTask(q)!; return { key: q.id, label: TASK_LABEL[task], criteria: names(task), weight: task === "writing_t2" ? 2 : 1, marks: subjectiveMarks(q.marks) }; }),
    ...(speaking.length ? [{ key: ALL_SPEAKING, label: "Speaking", criteria: names("speaking_p1"), weight: 1, marks: speaking.reduce((n, q) => n + subjectiveMarks(q.marks), 0) }] : []),
  ];
}

export type HandResult = { band: number | null; score: number; items: HandItems };
/** Null until every criterion has a band. `auto`: what the other questions of the homework earned. */
export function markByHand(questions: Question[], parts: HandPart[], bands: HandBands, feedback: Record<string, string> = {}, auto?: { earned: number; total: number; weight?: number | null }): HandResult | null {
  const out: { part: HandPart; band: number }[] = [], items: HandItems = {};
  for (const part of parts) {
    const criteria = part.criteria.map((name) => ({ name, band: bands[`${part.key}:${name}`] }));
    if (criteria.some((c) => c.band == null)) return null;
    out.push({ part, band: bandFromCriteria(criteria.map((c) => c.band!))! });
    items[part.key] = { criteria: criteria as { name: string; band: number }[], ...(feedback[part.key]?.trim() ? { feedback: feedback[part.key].trim() } : {}) };
  }
  if (!out.length) return null;
  const mixed = parts.some((p) => p.key === ALL_SPEAKING) && parts.length > 1;
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  const band = mixed || !speakingIsWhole(questions) ? null : Math.floor((out.reduce((n, p) => n + p.band * p.part.weight, 0) / weight) * 2 + 1e-9) / 2;
  const score = finalScore({ objectiveEarned: auto?.earned ?? 0, objectiveTotal: auto?.total ?? 0, objectiveWeight: auto?.weight ?? null, subjective: out.map((p) => ({ marks: p.part.marks, percent: bandPercent(p.band) })) })!;
  return { band, score, items };
}

/** The marks a mentor gave before, back in the form. */
export function handState(items: Record<string, AssessmentItem> | null | undefined): { bands: HandBands; feedback: Record<string, string> } {
  const bands: HandBands = {}, feedback: Record<string, string> = {};
  for (const [key, it] of Object.entries(items ?? {})) {
    for (const c of it.criteria ?? []) bands[`${key}:${c.name}`] = c.band;
    if (it.feedback) feedback[key] = it.feedback;
  }
  return { bands, feedback };
}
