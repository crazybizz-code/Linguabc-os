/**
 * The engine releases this app can run. A job is pinned to one release when
 * it is created (assessment_jobs.engine_version, migration 0080); the worker
 * tells the queue which releases it has, claims only those jobs, and marks
 * every answer of a job, in every batch and retry, with the job's own
 * release. There is deliberately no "use the current one" fallback.
 *
 * Publishing a new release: keep the old prompt module under its version,
 * add the new one here and in release.ts, deploy, and only then make it
 * current in the database (see 0080). Remove an old release from this list
 * only when no waiting or running job is pinned to it. Pure.
 */
import { outputSchema, speakingPrompt, writingPrompt, type SpeakingInput, type WritingInput } from "./prompt.ts";
import { PROMPT_VERSION, RELEASE_MODEL, RELEASES, stamp, type Release } from "./release.ts";
import type { TaskKind } from "./rubrics.ts";
import { resolveTask, type ResolvedTask } from "./tasks.ts";
import { checkItem, type CheckContext, type CheckResult } from "./validate.ts";

export type Engine = {
  version: string;
  /** The model this release marks with (release.ts). */
  model: string;
  resolveTask: (type: "open" | "speak", prompt: string, authored?: unknown) => ResolvedTask;
  writingPrompt: (i: WritingInput, nonce: string) => { system: string; user: string };
  speakingPrompt: (i: SpeakingInput, nonce: string) => { system: string; user: string };
  outputSchema: (task: TaskKind) => Record<string, unknown>;
  checkItem: (type: "open" | "speak", value: unknown, ctx: CheckContext) => CheckResult;
  /** What is stored with the result: this release and each answer's task. */
  stamp: (tasks: ResolvedTask[]) => string;
};

const release = (version: string): Release & { rubrics: string } => {
  const r = RELEASES.find((x) => x.prompt === version);
  if (!r?.rubrics) throw new Error(`engines.ts: ${version} is not a release with rubrics`);
  return r as Release & { rubrics: string };
};

function build(version: string): Engine {
  const r = release(version), model = RELEASE_MODEL[version];
  if (!model) throw new Error(`engines.ts: ${version} has no model`);
  return Object.freeze({
    version, model, resolveTask,
    writingPrompt: (i: WritingInput, nonce: string) => writingPrompt({ ...i, set: r.rubrics }, nonce),
    speakingPrompt: (i: SpeakingInput, nonce: string) => speakingPrompt({ ...i, set: r.rubrics }, nonce),
    outputSchema: (task: TaskKind) => outputSchema(task, r.rubrics),
    checkItem: (type: "open" | "speak", value: unknown, ctx: CheckContext) => checkItem(type, value, { ...ctx, set: r.rubrics }),
    stamp: (tasks: ResolvedTask[]) => stamp(tasks, r),
  });
}

export const ENGINES: readonly Engine[] = Object.freeze([build(PROMPT_VERSION)]);
