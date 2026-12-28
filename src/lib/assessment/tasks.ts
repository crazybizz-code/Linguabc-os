/**
 * Which IELTS task a written or spoken question is. The author says so with
 * `task` on the question; for older questions without it, a careful guess is
 * made from the wording, and the result records that it was a guess. Pure.
 */
import type { TaskKind, WritingTask, SpeakingPart } from "./rubrics.ts";
import type { LevelTask } from "./levels.ts";
import { minimumWords } from "./text.ts";

export const WRITING_TASKS: readonly WritingTask[] = ["writing_academic_t1", "writing_general_t1", "writing_t2", "writing_practice"];
export const SPEAKING_PARTS: readonly SpeakingPart[] = ["speaking_p1", "speaking_p2", "speaking_p3"];

/** Labels, translated in the UI. */
export const TASK_LABEL: Readonly<Record<TaskKind | LevelTask, string>> = {
  writing_academic_t1: "Writing Task 1 (Academic)",
  writing_general_t1: "Writing Task 1 (General Training)",
  writing_t2: "Writing Task 2",
  writing_practice: "Writing practice (not an IELTS task)",
  speaking_p1: "Speaking Part 1",
  speaking_p2: "Speaking Part 2",
  speaking_p3: "Speaking Part 3",
  writing_level: "Writing at the student's level",
  speaking_level: "Speaking at the student's level",
};

export type ResolvedTask = { task: TaskKind | LevelTask; guessed: boolean };

/** The tasks a question of this type may be. */
export const tasksFor = (type: string, course?: string): readonly TaskKind[] => type === "speak" ? (course === "general" ? [] : SPEAKING_PARTS)
  : type !== "open" ? [] : WRITING_TASKS.filter((t) => t === "writing_practice" || !course
    || (course !== "general" && t !== (course === "ielts_general" ? "writing_academic_t1" : "writing_general_t1")));

/** Only these have an IELTS band, and only in an IELTS course (app.has_band and app.shown_items, 0098). */
export const isIeltsTask = (task: unknown) => typeof task === "string" && task !== "writing_practice" && ([...WRITING_TASKS, ...SPEAKING_PARTS] as string[]).includes(task);
/** Speaking has an overall band only with all three parts (app.speaking_is_whole, 0101). A follow-up is no part. */
export function speakingIsWhole(questions: { type: string; task?: unknown; options?: unknown; followup?: boolean }[]): boolean {
  const s = questions.filter((q) => q.type === "speak");
  return !s.length || SPEAKING_PARTS.every((p) => s.some((q) => !q.followup && authoredTask(q) === p));
}
/** Has this question IELTS criteria? */
export const hasCriteria = (course: string | null | undefined, q: { type: string; task?: unknown; options?: unknown }) =>
  !!course && course !== "general" && (q.type === "open" || q.type === "speak") && isIeltsTask(authoredTask(q));
/** May the whole of this work carry a band? */
export function hasBand(course: string | null | undefined, questions: { type: string; task?: unknown; options?: unknown; followup?: boolean }[]): boolean {
  const s = questions.filter((q) => q.type === "open" || q.type === "speak");
  return !!course && course !== "general" && s.length > 0 && s.every((q) => isIeltsTask(authoredTask(q))) && speakingIsWhole(questions);
}

/** A stored value, when it is a real task for this question type. */
export function taskOf(type: string, value: unknown): TaskKind | undefined {
  return tasksFor(type).find((t) => t === value);
}

/**
 * Before migration 0080, create_custom_assignment dropped `task`, so the
 * choice was also kept as a tagged option. Nothing writes the tag any more;
 * homework saved with it still reads correctly (here and app.question_task).
 */
const TASK_TAG = "jamy-task:";

/** The task the author chose for a stored question, if any. */
export function authoredTask(q: { type: string; task?: unknown; options?: unknown }): TaskKind | undefined {
  const tag = Array.isArray(q.options) ? q.options.find((o) => typeof o === "string" && o.startsWith(TASK_TAG)) : undefined;
  return taskOf(q.type, q.task) ?? taskOf(q.type, tag?.slice(TASK_TAG.length));
}

export function guessTask(type: "open" | "speak", prompt: string): TaskKind {
  const p = prompt.toLowerCase();
  if (type === "speak") {
    if (/you should say|cue card|\b(one|1) to (two|2) minutes\b/.test(p)) return "speaking_p2";
    if (/why do you think|do you think|in your opinion|do you agree|\bsociety\b|in the future|\bnowadays\b/.test(p)) return "speaking_p3";
    return "speaking_p1";
  }
  // a stated length well under an IELTS task is ordinary homework
  const min = minimumWords(prompt);
  if (min != null && min < 150) return "writing_practice";
  if (/\bwrite an? (\w+ )?letter\b|\bbegin your letter\b|\bdear (sir|madam|\w+,|\.{2,}|…)/.test(p)) return "writing_general_t1";
  if (/\b(charts?|graphs?|tables?|diagrams?|maps?|plans?|flow-?charts?)\b[^.]{0,60}\b(below|shows?|illustrates?|gives?|compares?|presents?)\b/.test(p)
      || /\bsummari[sz]e the information\b|\breporting the main features\b/.test(p)) return "writing_academic_t1";
  if ((min != null && min >= 250)
      || /to what extent|agree or disagree|discuss both|both (these )?views|advantages (and|outweigh)|give reasons for your answer|positive or negative development/.test(p)) return "writing_t2";
  return "writing_practice";
}

/** The author's task, or a guess when there is none (or it does not fit the question type). */
export function resolveTask(type: "open" | "speak", prompt: string, authored?: unknown): ResolvedTask {
  const task = taskOf(type, authored);
  return task ? { task, guessed: false } : { task: guessTask(type, prompt), guessed: true };
}
