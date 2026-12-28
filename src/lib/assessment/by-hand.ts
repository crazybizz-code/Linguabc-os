/**
 * IELTS work marked by a mentor, criterion by criterion: the same criteria,
 * the same averages and the same percentages as an AI result
 * (app.exam_estimate, app.band_percent). The database checks the marks and
 * works out the band again (app.hand_items, app.items_band, 0101).
 * Everything that is no IELTS task gets marks for its level instead: four
 * criteria out of 5 and a percentage, never a band (levels.ts, 0102). Pure.
 */
import type { Question } from "../questions.ts";
import { LEVEL_CRITERIA, levelPercent } from "./levels.ts";
import { bandFromCriteria } from "./policy.ts";
import { rubricFor } from "./rubrics.ts";
import { bandPercent, finalScore, subjectiveMarks } from "./score.ts";
import { authoredTask, hasCriteria, speakingIsWhole, TASK_LABEL } from "./tasks.ts";
import type { AssessmentItem } from "./view.ts";

/** All the speaking of a homework is marked once, as an examiner does. No question id can be this. */
export const ALL_SPEAKING = ":speaking";
/** `weight`: for the band, where writing Task 2 counts twice. `marks`: for the score, as the author set them. */
export type HandPart = { key: string; label: string; criteria: string[]; weight: number; marks: number; /** Marks out of 5 for the level, not bands. */ level?: boolean };
/** "part key:criterion" to a band, or a mark out of 5. */
export type HandBands = Record<string, number | undefined>;
export type HandItems = Record<string, { criteria: { name: string; band?: number; mark?: number }[]; feedback?: string }>;

const names = (task: Parameters<typeof rubricFor>[0]) => rubricFor(task).criteria.map((c) => c.name);

/** Each written task has its own four criteria; speaking has four for all of it. */
export function handParts(course: string | null | undefined, questions: Question[]): HandPart[] {
  const spoken = questions.filter((q) => q.type === "speak"), ielts = spoken.some((q) => hasCriteria(course, q)), speaking = spoken;
  return [
    ...questions.filter((q) => q.type === "open").map((q) => { if (!hasCriteria(course, q)) return { key: q.id, label: "Written answer", criteria: [...LEVEL_CRITERIA.open], weight: 1, marks: subjectiveMarks(q.marks), level: true }; const task = authoredTask(q)!; return { key: q.id, label: TASK_LABEL[task], criteria: names(task), weight: task === "writing_t2" ? 2 : 1, marks: subjectiveMarks(q.marks) }; }),
    ...(speaking.length ? [{ key: ALL_SPEAKING, label: "Speaking", criteria: ielts ? names("speaking_p1") : [...LEVEL_CRITERIA.speak], weight: 1, marks: speaking.reduce((n, q) => n + subjectiveMarks(q.marks), 0), ...(ielts ? {} : { level: true }) }] : []),
  ];
}

export type HandResult = { band: number | null; score: number; items: HandItems };
/** Null until every criterion has a band. `auto`: what the other questions of the homework earned. */
export function markByHand(questions: Question[], parts: HandPart[], bands: HandBands, feedback: Record<string, string> = {}, auto?: { earned: number; total: number; weight?: number | null }): HandResult | null {
  const out: { part: HandPart; band: number; percent: number }[] = [], items: HandItems = {};
  for (const part of parts) {
    const given = part.criteria.map((name) => bands[`${part.key}:${name}`]);
    if (given.some((n) => n == null)) return null;
    const ns = given as number[], band = part.level ? 0 : bandFromCriteria(ns)!;
    out.push({ part, band, percent: part.level ? levelPercent(ns)! : bandPercent(band) });
    items[part.key] = { criteria: part.criteria.map((name, i) => (part.level ? { name, mark: ns[i] } : { name, band: ns[i] })), ...(feedback[part.key]?.trim() ? { feedback: feedback[part.key].trim() } : {}) };
  }
  if (!out.length) return null;
  const mixed = parts.some((p) => p.key === ALL_SPEAKING) && parts.length > 1;
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  const band = mixed || parts.some((p) => p.level) || !speakingIsWhole(questions) ? null : Math.floor((out.reduce((n, p) => n + p.band * p.part.weight, 0) / weight) * 2 + 1e-9) / 2;
  const score = finalScore({ objectiveEarned: auto?.earned ?? 0, objectiveTotal: auto?.total ?? 0, objectiveWeight: auto?.weight ?? null, subjective: out.map((p) => ({ marks: p.part.marks, percent: p.percent })) })!;
  return { band, score, items };
}

/** The AI's marks as a start for the mentor's own: one set for all the speaking, the mean of its answers to the nearest half. */
export function fromAi(items: Record<string, AssessmentItem> | null | undefined, parts: HandPart[]): Record<string, AssessmentItem> {
  const out: Record<string, AssessmentItem> = {}, all = Object.entries(items ?? {});
  for (const p of parts) {
    const mine = p.key === ALL_SPEAKING ? all.filter(([, i]) => i.type === "speak").map(([, i]) => i) : all.filter(([k]) => k === p.key).map(([, i]) => i);
    const criteria = p.criteria.flatMap((name) => {
      const given = mine.flatMap((i) => i.criteria ?? []).filter((c) => c.name === name).map((c) => (p.level ? c.mark : c.band)).filter((n): n is number => n != null);
      if (!given.length) return [];
      const v = Math.round((given.reduce((a, b) => a + b, 0) / given.length) * 2) / 2;
      return [p.level ? { name, mark: v } : { name, band: v }];
    });
    if (criteria.length) out[p.key] = { type: mine[0].type, criteria, ...(mine.length === 1 && mine[0].feedback ? { feedback: mine[0].feedback } : {}) } as AssessmentItem;
  }
  return out;
}

/** The marks a mentor gave before, back in the form. */
export function handState(items: Record<string, AssessmentItem> | null | undefined): { bands: HandBands; feedback: Record<string, string> } {
  const bands: HandBands = {}, feedback: Record<string, string> = {};
  for (const [key, it] of Object.entries(items ?? {})) {
    for (const c of it.criteria ?? []) bands[`${key}:${c.name}`] = c.mark ?? c.band;
    if (it.feedback) feedback[key] = it.feedback;
  }
  return { bands, feedback };
}
