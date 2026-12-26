/**
 * A test marked by a mentor, criterion by criterion: the same criteria, the
 * same averages and the same percentages as an AI result (app.exam_estimate,
 * app.band_percent). Pure; the mentor sees the result and saves it as theirs.
 */
import type { ExamKind } from "../exams.ts";
import type { Question } from "../questions.ts";
import { bandFromCriteria } from "./policy.ts";
import { rubricFor } from "./rubrics.ts";
import { bandPercent, finalScore, subjectiveMarks } from "./score.ts";
import type { TaskKind } from "./rubrics.ts";

export type HandPart = { label: string; criteria: string[]; weight: number };
/** "part:criterion" to a band. */
export type HandBands = Record<string, number | undefined>;

/** Speaking: four criteria for the whole test. Writing: four for each task; Task 2 counts twice. */
export function handParts(exam: ExamKind, questions: Question[]): HandPart[] {
  const names = (task: TaskKind) => rubricFor(task).criteria.map((c) => c.name);
  if (exam === "speaking") return [{ label: "Speaking test", criteria: names("speaking_p1"), weight: 1 }];
  return questions.filter((q) => q.type === "open").slice(0, 2)
    .map((q, i) => ({ label: i === 0 ? "Task 1" : "Task 2", criteria: names((q.task ?? "writing_t2") as TaskKind), weight: subjectiveMarks(q.marks) }));
}

export function examByHand(parts: HandPart[], bands: HandBands): { band: number; score: number; parts: { label: string; band: number; criteria: { name: string; band: number }[] }[] } | null {
  const out = [];
  for (const [i, p] of parts.entries()) {
    const criteria = p.criteria.map((name) => ({ name, band: bands[`${i}:${name}`] }));
    if (criteria.some((c) => c.band == null)) return null;
    out.push({ label: p.label, criteria: criteria as { name: string; band: number }[], band: bandFromCriteria(criteria.map((c) => c.band!))! });
  }
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  if (!weight) return null;
  const band = Math.floor((out.reduce((n, p, i) => n + p.band * parts[i].weight, 0) / weight) * 2 + 1e-9) / 2;
  const score = finalScore({ objectiveEarned: 0, objectiveTotal: 0, objectiveWeight: null, subjective: out.map((p, i) => ({ marks: parts[i].weight, percent: bandPercent(p.band) })) })!;
  return { band, score, parts: out };
}
