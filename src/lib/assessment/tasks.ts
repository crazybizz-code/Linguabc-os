/**
 * Which IELTS task a written or spoken question is. The author says so with
 * `task` on the question; for older questions without it, a careful guess is
 * made from the wording, and the result records that it was a guess. Pure.
 */
import type { TaskKind, WritingTask, SpeakingPart } from "./rubrics.ts";
import { minimumWords } from "./text.ts";

export const WRITING_TASKS: readonly WritingTask[] = ["writing_academic_t1", "writing_general_t1", "writing_t2", "writing_practice"];
export const SPEAKING_PARTS: readonly SpeakingPart[] = ["speaking_p1", "speaking_p2", "speaking_p3"];

/** Labels, translated in the UI. */
export const TASK_LABEL: Readonly<Record<TaskKind, string>> = {
  writing_academic_t1: "Writing Task 1 (Academic)",
  writing_general_t1: "Writing Task 1 (General Training)",
  writing_t2: "Writing Task 2",
  writing_practice: "Writing practice (not an IELTS task)",
  speaking_p1: "Speaking Part 1",
  speaking_p2: "Speaking Part 2",
  speaking_p3: "Speaking Part 3",
};

export type ResolvedTask = { task: TaskKind; guessed: boolean };

/** The tasks a question of this type may be. */
export const tasksFor = (type: string): readonly TaskKind[] => type === "speak" ? SPEAKING_PARTS : type === "open" ? WRITING_TASKS : [];

/** A stored value, when it is a real task for this question type. */
export function taskOf(type: string, value: unknown): TaskKind | undefined {
  return tasksFor(type).find((t) => t === value);
}

/**
 * How the author's choice is stored. create_custom_assignment (0017) rebuilds
 * each question from a fixed list of fields and drops `task`, but keeps
 * `options`, which nothing else reads on a written or spoken question. So the
 * choice is written to both: `task`, and one tagged option. Once a migration
 * lets `task` through, the tag can go; authoredTask() must keep reading it.
 */
const TASK_TAG = "jamy-task:";

export function storedTask(type: string, value: unknown): { task?: TaskKind; options?: string[] } {
  const task = taskOf(type, value);
  return task ? { task, options: [TASK_TAG + task] } : {};
}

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
