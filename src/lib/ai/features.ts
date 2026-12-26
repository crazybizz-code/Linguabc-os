/**
 * Which key, model and privacy rules each AI feature uses. Server-only
 * settings, read here and nowhere else.
 *
 * Keys. Every feature has its own, so each can have its own spending limit
 * at the provider and be switched off alone. Use different values on staging
 * and production. A feature without its own key uses the shared one
 * (OPENROUTER_API_KEY, FISH_AUDIO_API_KEY), unless AI_REQUIRE_FEATURE_KEYS=on:
 * then it is off.
 *
 * Models. Drafting takes its model from the environment. Marking never does:
 * its model belongs to the engine release (src/lib/assessment/release.ts).
 *
 * Privacy. Students' writing and voices, and uploaded documents, go only to
 * providers that keep nothing (PRIVATE below). Marking also needs
 * AI_STUDENT_PRIVACY=confirmed: a request can ask OpenRouter for zero
 * retention, but the account's own setting decides whether that includes
 * providers that store flagged prompts, and no request can check it. The
 * person who checked the account says so here; until then marking waits.
 */
export const AI_KEYS = {
  speaking_exam: "AI_SPEAKING_EXAM_OPENROUTER_API_KEY",
  writing_exam: "AI_WRITING_EXAM_OPENROUTER_API_KEY",
  homework_marking: "AI_HOMEWORK_MARKING_OPENROUTER_API_KEY",
  homework_generation: "AI_HOMEWORK_GENERATION_OPENROUTER_API_KEY",
  extraction: "AI_EXTRACTION_OPENROUTER_API_KEY",
  library_text: "AI_LIBRARY_TEXT_OPENROUTER_API_KEY",
} as const;
export type AiFeature = keyof typeof AI_KEYS;
export type MarkingFeature = "speaking_exam" | "writing_exam" | "homework_marking";
export type DraftFeature = Exclude<AiFeature, MarkingFeature>;

const MARKING: ReadonlySet<AiFeature> = new Set<AiFeature>(["speaking_exam", "writing_exam", "homework_marking"]);
export const isMarking = (f: AiFeature): f is MarkingFeature => MARKING.has(f);
/** Personal work: zero retention only, and never through the Gemini API, where a request cannot ask for it. */
export const isPrivate = (f: AiFeature) => isMarking(f) || f === "extraction";

const env = (name: string) => (process.env[name] ?? "").trim() || undefined;
const ownKeysOnly = () => env("AI_REQUIRE_FEATURE_KEYS")?.toLowerCase() === "on";

export const openRouterKey = (f: AiFeature) => env(AI_KEYS[f]) ?? (ownKeysOnly() ? undefined : env("OPENROUTER_API_KEY"));
export const geminiKey = (f: AiFeature) => (isPrivate(f) || ownKeysOnly() ? undefined : env("GEMINI_API_KEY"));
/** Every OpenRouter key in use, once each. */
export const openRouterKeys = () => [...new Set((Object.keys(AI_KEYS) as AiFeature[]).map(openRouterKey).filter((k) => k !== undefined))];

export function providerFor(f: AiFeature): "openrouter" | "google" | null {
  if (isMarking(f) && env("AI_STUDENT_PRIVACY")?.toLowerCase() !== "confirmed") return null;
  return openRouterKey(f) ? "openrouter" : geminiKey(f) ? "google" : null;
}
export const aiConfigured = (f: AiFeature) => providerFor(f) !== null;

const DRAFT_MODEL: Record<DraftFeature, string> = { homework_generation: "AI_GENERATION_MODEL", extraction: "AI_EXTRACTION_MODEL", library_text: "AI_LIBRARY_MODEL" };
/**
 * The cheapest model with a zero-retention host that can do the job: writing
 * needs only text; a worksheet may be a PDF, which Mistral Large does not take.
 * Teachers check every draft before it is used, so no calibration decides this.
 */
const DRAFT_DEFAULT: Record<DraftFeature, string> = { homework_generation: "mistralai/mistral-large-4-0", extraction: "openai/gpt-6.1-terra", library_text: "google/gemini-3.7-flash" };
/** The model a drafting request will go to, and whether the provider reports each request's cost. */
export const draftModel = (f: DraftFeature) => providerFor(f) === "google"
  ? { model: env("GEMINI_MODEL") ?? "gemini-3.7-flash", costReported: false }
  : { model: env(DRAFT_MODEL[f]) ?? env("OPENROUTER_MODEL") ?? DRAFT_DEFAULT[f], costReported: true };

/**
 * The model that hears an answer and asks a follow-up in a speaking test
 * (src/lib/speaking-exam). It gives no marks. Not set: the author's own
 * follow-ups are asked. It must be a model in routes.ts that takes recordings.
 */
export const followupModel = () => env("AI_FOLLOWUP_MODEL") ?? null;

/** Recordings: a centre's homework, or Jamy's library. */
export type VoiceUser = "centre" | "library";
export const fishKey = (who: VoiceUser) =>
  env(who === "centre" ? "CENTRE_TTS_FISH_API_KEY" : "LIBRARY_TTS_FISH_API_KEY") ?? (ownKeysOnly() ? undefined : env("FISH_AUDIO_API_KEY"));
