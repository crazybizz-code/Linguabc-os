/**
 * The engine releases this app can run. A job is pinned to one release when
 * it is created (assessment_jobs.engine_version, migration 0080); the worker
 * tells the queue which releases it has, claims only those jobs, and marks
 * every answer of a job, in every batch and retry, with the job's own
 * release. There is deliberately no "use the current one" fallback, and no
 * other model when a release's own cannot be used: the job waits.
 *
 * A release is made of three parts (providers.ts). A part may be null: that
 * kind of work is not marked by the AI, costs nothing and goes to the mentor.
 *
 * Publishing a new release (docs/ASSESSMENT-ENGINE.md): pass the gate in
 * docs/CALIBRATION.md with a candidate (candidates.ts), add it here and in
 * release.ts, deploy, and only then make it current in the database (see
 * 0080). Remove an old release from this list only when no waiting or
 * running job is pinned to it. Pure.
 */
import { levelSpeaking, levelWriting } from "./level-marker.ts";
import { levelTask } from "./levels.ts";
import { homeworkMarker, oneStepSpeaking, writingAssessor, type HomeworkMarker, type SpeakingAssessor, type WritingAssessor } from "./providers.ts";
import { LEVEL_VERSION, PROMPT_VERSION, RELEASE_MODEL, RELEASES, stamp, type Release } from "./release.ts";
import { resolveTask, type ResolvedTask } from "./tasks.ts";

export type Parts = { writing: WritingAssessor | null; homework: HomeworkMarker | null; speaking: SpeakingAssessor | null };
export type Engine = Parts & {
  version: string;
  /** The model a claim reserves for (release.ts): the dearest one, when the parts use several. Each call then reserves for its own. */
  model: string;
  resolveTask: (type: "open" | "speak", prompt: string, authored?: unknown) => ResolvedTask;
  /** What is stored with the result: this release and each answer's task. */
  stamp: (tasks: ResolvedTask[]) => string;
};

export const engine = (version: string, model: string, parts: Parts, r: Pick<Release, "prompt" | "rubrics">): Engine =>
  Object.freeze({ version, model, ...parts, resolveTask, stamp: (tasks: ResolvedTask[]) => stamp(tasks, r) });

/** One model for everything, a recording included: how assess-2026-12.2 marks. */
export const oneModel = (model: string, set: string): Parts =>
  ({ writing: writingAssessor(model, set), homework: homeworkMarker(model, set), speaking: oneStepSpeaking(model, set) });

/** General English by the level. It has no part for a timed test: those are IELTS only. */
function levels(version: string): Engine {
  const r = RELEASES.find((x) => x.prompt === version)!, model = RELEASE_MODEL[version];
  return Object.freeze({ ...engine(version, model, { writing: null, homework: levelWriting(model), speaking: levelSpeaking(model) }, r), resolveTask: (type: "open" | "speak") => ({ task: levelTask(type), guessed: false }) });
}

function published(version: string): Engine {
  const r = RELEASES.find((x) => x.prompt === version), model = RELEASE_MODEL[version];
  if (!r?.rubrics) throw new Error(`engines.ts: ${version} is not a release with rubrics`);
  if (!model) throw new Error(`engines.ts: ${version} has no model`);
  return engine(version, model, oneModel(model, r.rubrics), r);
}

export const ENGINES: readonly Engine[] = Object.freeze([published(PROMPT_VERSION), levels(LEVEL_VERSION)]);
