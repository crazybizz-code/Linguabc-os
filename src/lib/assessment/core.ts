/**
 * The shared assessment engine's pure core: turns what the model returned
 * into a checked, versioned Assessment. The model only proposes criterion
 * bands and comments; bands are snapped, totals computed (scoring.ts),
 * quotations verified against the student's own words, and every result
 * carries the rubric, prompt, scoring policy, model and mode that made it.
 *
 * Both workflows use this: "manual" (a teacher asks for a draft in the review
 * dialog) and "auto" (a job assesses a submission when it arrives). The mode is
 * recorded; the result is a draft for a teacher either way, never shown to a
 * student by itself.
 * Pure module: tested in tests/ts/assessment.test.mjs.
 */
import { rubricFor, rubricRef, TASK_LABEL, type CriterionKey, type Rubric, type SpeakingPart, type TaskKind, type WritingTask } from "./rubrics.ts";
import { homeworkScore, POLICY, snapCriterion, taskBand, wordCount, writingBand } from "./scoring.ts";
import { PROMPT_VERSION } from "./prompts.ts";

export const ENGINE_VERSION = "jamy-assess-1.0.0";
export type AssessmentMode = "manual" | "auto";

export type WritingTaskInput = { task: WritingTask; prompt: string; answer: string; guessed?: boolean };
export type SpeakingPartInput = { task: SpeakingPart; prompt: string; audio: { mimeType: string; data: string } | null; guessed?: boolean };
export type Visual = { text?: string | null; image?: { mimeType: string; data: string } | null };

export type AssessedCriterion = { key: CriterionKey; name: string; band: number | null; comment: string };
export type AssessedTask = {
  task: TaskKind; label: string; guessed: boolean; rubric: string;
  criteria: AssessedCriterion[]; band: number | null; partial: boolean; missing: CriterionKey[];
  words?: number; minWords?: number; underLength?: boolean;
};
export type Correction = { original: string; better: string; why: string };
export type Assessment = {
  skill: "writing" | "speaking";
  tasks: AssessedTask[];
  /** Writing: both tasks combined with Task 2 weighted (null unless Task 1 and Task 2 were both assessed). Speaking: the band across the parts. */
  section: { band: number | null; rule: string };
  /** Homework score out of 100 suggested from the band (the teacher decides). */
  score: number | null;
  transcripts?: string[];
  corrections: Correction[];
  feedback: string;
  warnings: string[];
  provenance: {
    engine: string; mode: AssessmentMode; rubrics: string[]; prompt: string; scoring: string; model: string;
    calibration: "uncalibrated" | "pilot" | "calibrated"; official: false; createdAt: string;
  };
};

type RawCriterion = { key?: unknown; band?: unknown; comment?: unknown };
type RawTask = { criteria?: RawCriterion[] };
export type RawOutput = { tasks?: RawTask[]; corrections?: unknown; feedback?: unknown; transcripts?: unknown };

const str = (x: unknown, max: number) => String(x ?? "").slice(0, max);

/** The model's criteria for one task, matched to the rubric by key; unknown keys are dropped. */
export function readCriteria(rubric: Rubric, raw: RawTask | undefined, opts: { hasAudio: boolean }): AssessedCriterion[] {
  const got = new Map<string, RawCriterion>();
  for (const c of Array.isArray(raw?.criteria) ? raw!.criteria : []) if (typeof c?.key === "string" && !got.has(c.key)) got.set(c.key, c);
  return rubric.criteria.map((c) => {
    const r = got.get(c.key);
    // pronunciation without audio is never accepted, whatever the model said
    const band = c.needsAudio && !opts.hasAudio ? null : snapCriterion(r?.band);
    const comment = c.needsAudio && !opts.hasAudio ? "Not assessed: no recording." : str(r?.comment, 400);
    return { key: c.key, name: c.name, band, comment };
  });
}

/** Corrections that quote the student's words exactly (case-insensitive for speech). */
export function keepQuoted(raw: unknown, source: string, opts: { caseInsensitive?: boolean } = {}): Correction[] {
  const hay = opts.caseInsensitive ? source.toLowerCase() : source;
  return (Array.isArray(raw) ? raw : []).slice(0, 6)
    .map((c) => ({ original: str(c?.original, 300), better: str(c?.better, 300), why: str(c?.why, 200) }))
    .filter((c) => c.original && hay.includes(opts.caseInsensitive ? c.original.toLowerCase() : c.original));
}

function provenance(mode: AssessmentMode, rubrics: Rubric[], model: string): Assessment["provenance"] {
  const order = { uncalibrated: 0, pilot: 1, calibrated: 2 } as const;
  const weakest = rubrics.reduce((a, r) => (order[r.calibration] < order[a] ? r.calibration : a), "calibrated" as Rubric["calibration"]);
  return {
    engine: ENGINE_VERSION, mode, rubrics: [...new Set(rubrics.map(rubricRef))], prompt: PROMPT_VERSION, scoring: POLICY.version,
    model, calibration: weakest, official: false, createdAt: new Date().toISOString(),
  };
}

/**
 * Writing: one model answer per task (each task is assessed independently).
 * `outputs[i]` is the model's answer for `tasks[i]`.
 */
export function buildWriting(input: { tasks: WritingTaskInput[]; visual?: Visual | null; mode: AssessmentMode; model: string; outputs: RawOutput[] }): Assessment {
  const warnings: string[] = [];
  const rubrics: Rubric[] = [];
  const tasks: AssessedTask[] = input.tasks.map((t, i) => {
    const rubric = rubricFor(t.task);
    rubrics.push(rubric);
    const criteria = readCriteria(rubric, input.outputs[i]?.tasks?.[0], { hasAudio: false });
    const tb = taskBand(rubric, Object.fromEntries(criteria.map((c) => [c.key, c.band])));
    const words = wordCount(t.answer);
    const underLength = rubric.minWords != null && words < rubric.minWords;
    if (t.guessed) warnings.push(`${TASK_LABEL[t.task]}: the task type was guessed from the wording. Set the task type on the question to be sure the right criteria are used.`);
    if (underLength) warnings.push(`${TASK_LABEL[t.task]}: ${words} words, under the ${rubric.minWords} the task asks for.`);
    if (t.task === "writing_academic_t1" && !input.visual?.text && !input.visual?.image) {
      warnings.push("Academic Task 1: no chart, table or diagram was attached, so the accuracy of the figures could not be checked.");
    }
    if (tb.missing.length) warnings.push(`${TASK_LABEL[t.task]}: the AI did not mark ${tb.missing.join(", ")}; no band was calculated.`);
    return { task: t.task, label: TASK_LABEL[t.task], guessed: !!t.guessed, rubric: rubricRef(rubric), criteria, band: tb.band, partial: tb.partial, missing: tb.missing, words, minWords: rubric.minWords, underLength };
  });

  const t1 = tasks.find((t) => t.task === "writing_academic_t1" || t.task === "writing_general_t1");
  const t2 = tasks.find((t) => t.task === "writing_t2");
  const both = t1 && t2 ? writingBand(t1.band, t2.band) : null;
  const section = both != null
    ? { band: both, rule: `Task 1 and Task 2 combined ${POLICY.writingWeights.task1}:${POLICY.writingWeights.task2} (Jamy policy)` }
    : tasks.length === 1 ? { band: tasks[0].band, rule: "Single task" } : { band: null, rule: "No combined band: a full Writing result needs one Task 1 and one Task 2" };

  const answers = input.tasks.map((t) => t.answer).join("\n");
  const first = input.outputs.find((o) => o) ?? {};
  return {
    skill: "writing", tasks, section, score: homeworkScore(section.band ?? tasks.find((t) => t.band != null)?.band ?? null),
    corrections: input.outputs.flatMap((o) => keepQuoted(o?.corrections, answers)).slice(0, 6),
    feedback: input.outputs.map((o) => str(o?.feedback, 1500).trim()).filter(Boolean).join("\n\n").slice(0, 1500) || str(first.feedback, 1500),
    warnings, provenance: provenance(input.mode, rubrics, input.model),
  };
}

/** Speaking: one model answer covering all the parts (the four criteria are judged across the whole performance). */
export function buildSpeaking(input: { parts: SpeakingPartInput[]; mode: AssessmentMode; model: string; output: RawOutput }): Assessment {
  const rubric = rubricFor("speaking_p1");
  const hasAudio = input.parts.length > 0 && input.parts.every((p) => p.audio != null);
  const warnings: string[] = [];
  if (!hasAudio) warnings.push("No recording for at least one part: pronunciation was not assessed and no Speaking band was calculated.");
  const kinds = new Set(input.parts.map((p) => p.task));
  if (kinds.size < 3) warnings.push(`Only ${[...kinds].map((k) => TASK_LABEL[k]).join(", ")} assessed: a band from part of the interview is a less reliable estimate.`);
  if (input.parts.some((p) => p.guessed)) warnings.push("The speaking part was guessed from the question wording for at least one recording.");

  const criteria = readCriteria(rubric, input.output?.tasks?.[0], { hasAudio });
  const tb = taskBand(rubric, Object.fromEntries(criteria.map((c) => [c.key, c.band])), { hasAudio });
  if (hasAudio && tb.missing.length) warnings.push(`The AI did not mark ${tb.missing.join(", ")}; no band was calculated.`);
  const transcripts = (Array.isArray(input.output?.transcripts) ? input.output.transcripts : []).slice(0, input.parts.length).map((t) => str(t, 6000));
  const heard = transcripts.join("\n");
  const task: AssessedTask = {
    task: input.parts[0]?.task ?? "speaking_p1", label: [...kinds].map((k) => TASK_LABEL[k]).join(" + ") || "Speaking",
    guessed: input.parts.some((p) => !!p.guessed), rubric: rubricRef(rubric), criteria, band: tb.band, partial: tb.partial, missing: tb.missing,
    words: wordCount(heard),
  };
  return {
    skill: "speaking", tasks: [task], section: { band: tb.band, rule: "Four criteria, equally weighted, across the parts given" },
    score: homeworkScore(tb.band), transcripts,
    corrections: keepQuoted(input.output?.corrections, heard, { caseInsensitive: true }),
    feedback: str(input.output?.feedback, 1500), warnings, provenance: provenance(input.mode, [rubric], input.model),
  };
}

/** The assessment as text for the teacher's feedback box (what they edit and save). */
export function assessmentAsText(a: Assessment): string {
  const lines = [a.feedback.trim()];
  if (a.corrections.length > 0) {
    lines.push("", "Corrections:");
    for (const c of a.corrections) lines.push(`- "${c.original}" → "${c.better}" (${c.why})`);
  }
  return lines.join("\n").slice(0, 2000);
}
