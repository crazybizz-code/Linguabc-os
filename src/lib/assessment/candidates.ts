/**
 * Marking set-ups that are being COMPARED (docs/CALIBRATION.md). None of
 * them can mark a student's work: the worker runs only ENGINES (engines.ts),
 * the database does not know these names, and nothing in the app imports
 * this file (tests/ts/engine-parts.test.mjs). A winner becomes a release.
 * Pure.
 */
import { routeOf } from "../ai/routes.ts";
import { homeworkMarker, writingAssessor } from "./providers.ts";
import type { HomeworkMarker, SpeakingAssessor, WritingAssessor } from "./providers.ts";
import { CURRENT_RUBRIC_SET } from "./rubrics.ts";
import { audioModelEvidence, azureSpeech, languageJudge, twoStepSpeaking } from "./speech/providers.ts";

export const CANDIDATE_SET = CURRENT_RUBRIC_SET;
/** Changes with every change to the prompts, checks or settings a candidate is compared with: results of different ones are never mixed. */
export const CANDIDATE_VERSION = "cand-2026-12.1";

export const WRITING_MODELS = Object.freeze({
  sol: "openai/gpt-6.1-sol", terra: "openai/gpt-6.1-terra", sonnet: "anthropic/claude-sonnet-5.6", opus: "anthropic/claude-opus-5.5", mistral: "mistralai/mistral-large-4-0",
});
export type TextModel = keyof typeof WRITING_MODELS;
const HEARING = Object.freeze({ voxtral: "mistralai/voxtral-small-24b-2507", mimo: "xiaomi/mimo-v2.6-pro", muse: "meta/muse-spark-open" });
export type Hearing = keyof typeof HEARING | "azure";
export const HEARINGS: readonly Hearing[] = ["azure", "voxtral", "mimo", "muse"];

export type Candidate = { id: string; writing: WritingAssessor | null; homework: HomeworkMarker | null; speaking: SpeakingAssessor | null; models: readonly string[] };

const has = <T extends object>(o: T, k: string): k is Extract<keyof T, string> => Object.hasOwn(o, k);

/**
 * "sol", "terra", "sonnet", "opus", "mistral": writing and homework.
 * "azure+terra", "voxtral+mistral", ...: speaking, who hears + who judges the language.
 */
export function candidate(id: string): Candidate | null {
  const [first, judge, ...more] = id.split("+");
  if (more.length) return null;
  if (judge === undefined) {
    if (!has(WRITING_MODELS, first)) return null;
    const model = WRITING_MODELS[first];
    return { id, writing: writingAssessor(model, CANDIDATE_SET), homework: homeworkMarker(model, CANDIDATE_SET), speaking: null, models: [model] };
  }
  if (!has(WRITING_MODELS, judge) || !(first === "azure" || has(HEARING, first))) return null;
  const hears = first === "azure" ? azureSpeech() : audioModelEvidence(HEARING[first], routeOf(HEARING[first])?.audio ?? [], CANDIDATE_SET);
  const speaking = twoStepSpeaking(hears, languageJudge(WRITING_MODELS[judge], CANDIDATE_SET), CANDIDATE_SET);
  return { id, writing: null, homework: null, speaking, models: speaking.models };
}
