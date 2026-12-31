/**
 * IELTS work marked by a mentor, criterion by criterion: the same criteria,
 * the same averages and the same percentages as an AI result. What is shown
 * here is a preview: the database checks the marks and works out the band
 * and the score itself (app.mentor_marks, 0111), with the same whole numbers.
 * A criterion the mentor leaves alone stays exactly as the AI gave it, also
 * when that is no half (the mean of several spoken answers, 6.25).
 * Everything that is no IELTS task gets marks for its level instead: four
 * criteria out of 5 and a percentage, never a band (levels.ts, 0102). Pure.
 */
import type { Question } from "../questions.ts";
import { LEVEL_CRITERIA } from "./levels.ts";
import { rubricFor } from "./rubrics.ts";
import { bandPercent, finalScore, ratio, subjectiveMarks } from "./score.ts";
import { authoredTask, hasCriteria, speakingIsWhole, TASK_LABEL } from "./tasks.ts";
import type { AssessmentItem } from "./view.ts";

/** All the speaking of a homework is marked once, as an examiner does. No question id can be this. */
export const ALL_SPEAKING = ":speaking";
/** `weight`: for the band, where writing Task 2 counts twice. `marks`: for the score, as the author set them. */
export type HandPart = { key: string; label: string; criteria: string[]; weight: number; marks: number; /** Marks out of 5 for the level, not bands. */ level?: boolean };
/** "part key:criterion" to a band, or a mark out of 5. */
export type HandBands = Record<string, number | undefined>;
export type HandItems = Record<string, { criteria: { name: string; band?: number; mark?: number; /** Left as the AI gave it: the database fills it in from the AI's result. */ ai?: true }[]; feedback?: string }>;
/** The AI's marks of one criterion, exactly: sums in half bands (or half marks) over `n` answers, and the same times each question's own marks. */
export type AiMark = { sum: number; n: number; weighted: number; marks: number };
export type AiMarks = Record<string, AiMark>;

const names = (task: Parameters<typeof rubricFor>[0]) => rubricFor(task).criteria.map((c) => c.name);

/** Each written task has its own four criteria; speaking has four for all of it. */
export function handParts(course: string | null | undefined, questions: Question[]): HandPart[] {
  const spoken = questions.filter((q) => q.type === "speak"), ielts = spoken.some((q) => hasCriteria(course, q)), speaking = spoken;
  return [
    ...questions.filter((q) => q.type === "open").map((q) => { if (!hasCriteria(course, q)) return { key: q.id, label: "Written answer", criteria: [...LEVEL_CRITERIA.open], weight: 1, marks: subjectiveMarks(q.marks), level: true }; const task = authoredTask(q)!; return { key: q.id, label: TASK_LABEL[task], criteria: names(task), weight: task === "writing_t2" ? 2 : 1, marks: subjectiveMarks(q.marks) }; }),
    ...(speaking.length ? [{ key: ALL_SPEAKING, label: "Speaking", criteria: ielts ? names("speaking_p1") : [...LEVEL_CRITERIA.speak], weight: 1, marks: speaking.reduce((n, q) => n + subjectiveMarks(q.marks), 0), ...(ielts ? {} : { level: true }) }] : []),
  ];
}

export type HandResult = { band: number | null; score: number; items: HandItems; /** A criterion is the mentor's own. */ changed: boolean };
/** What the form shows for a criterion the AI marked. */
export const aiValue = (m: AiMark) => m.sum / (2 * m.n);

/** The AI's marks as the start of the form. A part counts only when the AI marked every answer of it, in the unit the mentor marks in. */
export function aiMarks(items: Record<string, AssessmentItem> | null | undefined, parts: HandPart[], questions: Question[]): AiMarks {
  const out: AiMarks = {};
  for (const p of parts) {
    const qs = questions.filter((q) => (p.key === ALL_SPEAKING ? q.type === "speak" : q.id === p.key));
    const given = p.criteria.map((name) => qs.map((q) => { const c = items?.[q.id]?.criteria?.find((x) => x.name === name); return p.level ? c?.mark : c?.band; }));
    if (!qs.length || given.some((g) => g.some((n) => n == null))) continue;
    const w = qs.map((q) => subjectiveMarks(q.marks));
    p.criteria.forEach((name, i) => {
      const halves = given[i].map((n) => Math.round(n! * 2));
      out[`${p.key}:${name}`] = { sum: halves.reduce((a, b) => a + b, 0), n: qs.length, weighted: halves.reduce((a, b, k) => a + b * w[k], 0), marks: w.reduce((a, b) => a + b, 0) };
    });
  }
  return out;
}

/**
 * Null until every criterion has a mark. `auto`: what the other questions of the homework earned. `ai`: the AI's marks (aiMarks),
 * and `whole`: its band and score, which stay to the last digit while no criterion is changed.
 */
export function markByHand(questions: Question[], parts: HandPart[], bands: HandBands, feedback: Record<string, string> = {}, auto?: { earned: number; total: number; weight?: number | null },
  ai: AiMarks = {}, whole?: { band: number | null; score: number | null } | null): HandResult | null {
  const out: { part: HandPart; halves: number; percent: number }[] = [], items: HandItems = {};
  let changed = false;
  for (const part of parts) {
    const from = ai[`${part.key}:${part.criteria[0]}`], n = from?.n ?? 1, marks = from?.marks ?? part.marks;
    let sum = 0, weighted = 0;
    const criteria: HandItems[string]["criteria"] = [];
    for (const name of part.criteria) {
      const k = `${part.key}:${name}`, v = bands[k], a = ai[k];
      if (v == null) return null;
      if (a && v === aiValue(a)) { sum += a.sum; weighted += a.weighted; criteria.push({ name, ai: true }); continue; }
      const h = Math.round(v * 2);
      changed = true; sum += h * n; weighted += h * marks; criteria.push(part.level ? { name, mark: v } : { name, band: v });
    }
    const halves = Math.floor(sum / (4 * n)), max = part.level ? 5 : 9;   // the mean, down to a half band
    out.push({ part, halves, percent: part.level || part.key === ALL_SPEAKING ? ratio(weighted * 10000, 2 * max * part.criteria.length * marks) / 100 : bandPercent(halves / 2) });
    items[part.key] = { criteria, ...(feedback[part.key]?.trim() ? { feedback: feedback[part.key].trim() } : {}) };
  }
  if (!out.length) return null;
  if (!changed && whole?.score != null) return { band: whole.band, score: whole.score, items, changed };
  const mixed = parts.some((p) => p.key === ALL_SPEAKING) && parts.length > 1;
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  const band = mixed || parts.some((p) => p.level) || !speakingIsWhole(questions) ? null : Math.floor(out.reduce((n, p) => n + p.halves * p.part.weight, 0) / weight) / 2;
  const score = finalScore({ objectiveEarned: auto?.earned ?? 0, objectiveTotal: auto?.total ?? 0, objectiveWeight: auto?.weight ?? null, subjective: out.map((p) => ({ marks: p.part.marks, percent: p.percent })) })!;
  return { band, score, items, changed };
}

/**
 * How the form opens: the marks the mentor gave before, else the AI's. In marks given before, a criterion left to the AI is
 * the AI's again, exactly; when the AI has marked the work once more since (`same` false) it keeps its number, or is empty when
 * that is no half and has to be given. `notes`: the mentor's notes on each task, also those that came with an approval.
 */
export function handState(items: Record<string, AssessmentItem> | null | undefined, ai: AiMarks = {}, notes?: Record<string, AssessmentItem> | null, same = true): { bands: HandBands; feedback: Record<string, string> } {
  const bands: HandBands = {}, feedback: Record<string, string> = {};
  if (!items) for (const [k, m] of Object.entries(ai)) bands[k] = aiValue(m);
  for (const [key, it] of Object.entries(items ?? {})) for (const c of it.criteria ?? []) {
    const k = `${key}:${c.name}`;
    const v = c.mark ?? c.band;
    bands[k] = c.from !== "ai" ? v : same && ai[k] ? aiValue(ai[k]) : v != null && Number.isInteger(v * 2) ? v : undefined;
  }
  for (const [key, it] of Object.entries(notes ?? items ?? {})) if (it.feedback) feedback[key] = it.feedback;
  return { bands, feedback };
}
