/**
 * What produced a stored result, exactly. Each release ties one prompt
 * version to one rubric set and one scoring policy. Releases are never
 * edited: a change to any of the three, or to how a task type is guessed
 * (tasks.ts), is a new prompt version and a new entry here. The database
 * holds the same list (assessment_engines, 0080) and pins each job to one.
 *
 * The stamp is written once, to submission_assessments.prompt_version, which
 * the database never lets anyone change (assessment_history_guard, 0078):
 *
 *   assess-2026-12.2+r1.1.0:AT
 *   prompt version   rubrics tasks, one letter per answered question in order
 *
 * A capital letter is the task the author chose, a small one a guess from
 * the wording. The column holds 40 characters, so a homework with more than
 * 16 written and spoken answers stores "*" and the distinct letters instead.
 * Results made before rubrics carry a plain version ("assess-2026-12.1") and
 * read as "no rubric recorded". Pure.
 */
import { CURRENT_RUBRIC_SET, RUBRIC_SETS, rubricFor, rubricRef, type TaskKind } from "./rubrics.ts";
import { SCORING_POLICY } from "./policy.ts";
import { LEVEL_POLICY, LEVEL_SET, type LevelTask } from "./levels.ts";
import type { ResolvedTask } from "./tasks.ts";

export type Release = { prompt: string; rubrics: string | null; scoring: string; calibration: "uncalibrated" | "pilot" | "calibrated" };

export const PROMPT_VERSION = "assess-2026-12.2";

/** Every release that has marked, or may have marked, real work. Add; never edit or remove. */
export const RELEASES: readonly Release[] = Object.freeze([
  Object.freeze({ prompt: "assess-2026-12.1", rubrics: null, scoring: "jamy-scoring-1.0.0", calibration: "uncalibrated" }),
  Object.freeze({ prompt: "assess-2026-12.2", rubrics: "1.1.0", scoring: "jamy-scoring-1.0.0", calibration: "uncalibrated" }),
  // General English by the level (levels.ts, level-marker.ts); beside the one above, for its own kind of homework
  Object.freeze({ prompt: "assess-2026-12.3", rubrics: LEVEL_SET, scoring: LEVEL_POLICY, calibration: "uncalibrated" }),
  // the supervised beta (0103): the same rubrics, with the task's pictures and speaking in two steps, on providers that keep nothing.
  // "uncalibrated" stays true until the gate in docs/CALIBRATION.md is passed; the pre-launch check does not change it.
  Object.freeze({ prompt: "assess-2027-01.1", rubrics: "1.1.0", scoring: "jamy-scoring-1.0.0", calibration: "uncalibrated" }),
  Object.freeze({ prompt: "assess-2027-01.2", rubrics: LEVEL_SET, scoring: LEVEL_POLICY, calibration: "uncalibrated" }),
] as Release[]);
/** The release for work marked by the level. The database makes it current apart from PROMPT_VERSION's (assessment_engines.scale, 0102). */
export const LEVEL_VERSION = "assess-2026-12.3";

/** The beta releases: IELTS, and General English by the level. The database decides where and when they mark (0103). */
export const BETA_VERSION = "assess-2027-01.1", BETA_LEVEL_VERSION = "assess-2027-01.2";
export const isBeta = (version: string | null | undefined) => version === BETA_VERSION || version === BETA_LEVEL_VERSION;

/**
 * The model that marks with each release. Part of the release: it is never
 * taken from the environment, and never changed here. Another model is a new
 * release, after calibration (docs/CALIBRATION.md).
 */
export const RELEASE_MODEL: Readonly<Record<string, string>> = Object.freeze({
  "assess-2026-12.2": "google/gemini-3.7-flash",
  "assess-2026-12.3": "google/gemini-3.7-flash",
  "assess-2027-01.1": "openai/gpt-6.1-terra",
  "assess-2027-01.2": "openai/gpt-6.1-terra",
});

/** Who hears the recordings in the beta releases; the model above judges the language from the transcript. */
export const BETA_HEARING = "mistralai/voxtral-small-24b-2507";

export const STAMP_MAX = 40;   // submission_assessments.prompt_version

const CODE: Readonly<Record<TaskKind | LevelTask, string>> = {
  writing_academic_t1: "A", writing_general_t1: "G", writing_t2: "T", writing_practice: "W",
  speaking_p1: "I", speaking_p2: "L", speaking_p3: "D",
  writing_level: "E", speaking_level: "S",
};
const TASK_BY_CODE = new Map(Object.entries(CODE).map(([t, c]) => [c, t as TaskKind | LevelTask]));

export function stamp(tasks: ResolvedTask[], of: Pick<Release, "prompt" | "rubrics"> = { prompt: PROMPT_VERSION, rubrics: CURRENT_RUBRIC_SET }): string {
  const head = `${of.prompt}+r${of.rubrics}:`;
  const codes = tasks.map((t) => (t.guessed ? CODE[t.task].toLowerCase() : CODE[t.task]));
  const room = STAMP_MAX - head.length;
  return head + (codes.length <= room ? codes.join("") : `*${[...new Set(codes)].sort().join("")}`);
}

export type StampInfo = {
  release: Release | null;
  /** One entry per answered question, in order; null when only the set of tasks was kept, or nothing was. */
  tasks: ResolvedTask[] | null;
  /** The rubrics used, as id@version. */
  rubrics: string[];
};

/** Reads a stored prompt_version. Unknown or older values give no rubric rather than a wrong one. */
export function readStamp(value: string | null | undefined): StampInfo {
  const m = /^([a-z0-9.-]+?)(?:\+r(\d+\.\d+\.\d+):(\*?)([A-Za-z]*))?$/.exec(value ?? "");
  const release = m ? RELEASES.find((r) => r.prompt === m[1] && r.rubrics === (m[2] ?? null)) ?? null : null;
  if (!m || !release || !m[2] || (m[2] !== LEVEL_SET && !RUBRIC_SETS[m[2]])) return { release, tasks: null, rubrics: [] };
  const tasks: ResolvedTask[] = [];
  for (const c of m[4]) {
    const task = TASK_BY_CODE.get(c.toUpperCase());
    if (!task) return { release, tasks: null, rubrics: [] };
    if ((task === "writing_level" || task === "speaking_level") !== (m[2] === LEVEL_SET)) return { release, tasks: null, rubrics: [] };
    tasks.push({ task, guessed: c !== c.toUpperCase() });
  }
  return { release, tasks: m[3] ? null : tasks, rubrics: [...new Set(tasks.map((t) => (m[2] === LEVEL_SET ? `jamy.${t.task.replace("_", "-")}@${LEVEL_SET}` : rubricRef(rubricFor(t.task as TaskKind, m[2])))))] };
}

/** Each answered question's task, or an empty map when the stamp does not say (or does not fit). */
export function tasksByQuestion(info: StampInfo, questions: { id: string; type: string }[], answers: Record<string, unknown>): Record<string, ResolvedTask> {
  // the same questions, in the same order, as app.assessment_questions (0078)
  const answered = questions.filter((q) => (q.type === "open" || q.type === "speak")
    && typeof answers[q.id] === "string" && (answers[q.id] as string).replace(/^ +| +$/g, "") !== "");
  if (!info.tasks || info.tasks.length !== answered.length) return {};
  return Object.fromEntries(answered.map((q, i) => [q.id, info.tasks![i]]));
}

// the current code and its release must agree; caught by the tests and at import
const current = RELEASES.find((r) => r.prompt === PROMPT_VERSION);
if (!current || current.rubrics !== CURRENT_RUBRIC_SET || current.scoring !== SCORING_POLICY.version) {
  throw new Error("release.ts: PROMPT_VERSION, the rubric set and the scoring policy do not match a release");
}
