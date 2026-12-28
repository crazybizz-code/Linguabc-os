/**
 * What an engine release is made of: one provider for each kind of work,
 * behind its own interface, so that one can be replaced (in a new release)
 * without touching the others or the queue. Pure: the AI clients are passed in.
 *
 *   WritingAssessor     the two tasks of a writing test
 *   HomeworkMarker      written homework answers
 *   SpeakingAssessor    every spoken answer
 *
 * Drafting has its own two (src/lib/ai/drafters.ts): HomeworkGenerator and
 * FileExtractor.
 *
 * A provider never talks to the database and never sends anything itself:
 * it hands each paid call to `call`, which registers it against the limits,
 * sends it and records what it cost. What it cannot mark it returns as null
 * with the reason, and the mentor marks it.
 */
import type { MarkingFeature } from "../ai/features.ts";
import { injectionSuspected, newNonce, outputSchema, speakingPrompt, writingPrompt } from "./prompt.ts";
import { measureRecording } from "./duration.ts";
import type { TaskKind } from "./rubrics.ts";
import type { LevelTask } from "./levels.ts";
import { checkItem, type CleanItem, type CleanLevelItem, type Flag } from "./validate.ts";
import type { SpeechEvidence } from "./speech/evidence.ts";
import { checkVisual, PICTURE_TOKENS, visualRules, withVisual, type PictureFile } from "./visual.ts";

export type Usage = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; unknown?: boolean; ref?: string };
export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export type JsonOptions = { feature: MarkingFeature; model: string; system?: string; temperature?: number; maxOutput: number; reasoningBudget?: number };
/** Throws errors with a `code` (AiErrorCode) and, when the provider billed the call, a `usage`. */
export type GenerateJson = (parts: Part[], schema: Record<string, unknown>, opts: JsonOptions) => Promise<{ data: unknown; usage: Usage }>;
/** A speech service that is not a language model (Azure): a WAV in, its own answer out. */
export type AnalyseSpeech = (wav: Uint8Array, opts: { model: string }) => Promise<{ data: unknown; usage: Usage }>;

export type Services = {
  generateJson: GenerateJson;
  speech?: AnalyseSpeech;
  /** Turns a recording into 16 kHz mono WAV, or null (speech/convert.ts). Without it, or when it fails, a format a model cannot take is not sent. */
  toWav?: (file: Uint8Array) => Promise<Uint8Array | null>;
};

/** One paid call, with the most it can use. audio (tokens) is counted in input too. */
export type Call = { model: string; input: number; audio: number; output: number; /** false: the provider names no price, the database uses its own list */ costReported?: boolean; send: () => Promise<{ data: unknown; usage: Usage }> };
export type Caller = (c: Call) => Promise<unknown>;

export type WrittenAnswer = { feature: MarkingFeature; task: TaskKind | LevelTask; prompt: string; answer: string; level: string | null; passage: string | null; /** The task's own pictures, opened and checked. Only for a marker that sees them. */ pictures?: PictureFile[] };
/** file: null when it could not be opened. */
export type SpokenAnswer = { feature: MarkingFeature; task: TaskKind | LevelTask; prompt: string; level: string | null; file: Uint8Array | null };
/** partial and evidence are for calibration and logs of a run; only item and flags are stored with the student's work. */
export type Marked = { item: CleanItem | CleanLevelItem | null; flags: Flag[]; partial?: Record<string, number | null>; evidence?: SpeechEvidence };

type Marker<K extends string, A> = {
  readonly kind: K;
  /** Every model it calls, for the reservation and the privacy check. */
  readonly models: readonly string[];
  /** It looks at the task's pictures. Without this, an answer that needs one never reaches it. */
  readonly sees?: boolean;
  readonly mark: (answer: A, services: Services, call: Caller) => Promise<Marked>;
};
export type WritingAssessor = Marker<"writing", WrittenAnswer>;
export type HomeworkMarker = Marker<"homework", WrittenAnswer>;
export type SpeakingAssessor = Marker<"speaking", SpokenAnswer>;

/** The model answered, but not in a way that can be used: SQL decides whether to try again. */
export class InvalidOutput extends Error {
  readonly code = "invalid_output";
  constructor(why: string) { super(why); }
}

export const unmarked = (...flags: Flag[]): Marked => ({ item: null, flags });

/** The IELTS markers know IELTS tasks only; a level task never reaches them (engines.ts). */
export function ieltsTask(task: TaskKind | LevelTask): TaskKind {
  if (task === "writing_level" || task === "speaking_level") throw new Error(`${task} is not marked by an IELTS rubric`);
  return task;
}

/** Rounded up: English is about four letters a token, Uzbek and Russian about two and a half. */
export const textTokens = (...texts: (string | unknown)[]) =>
  Math.ceil(texts.reduce<number>((n, x) => n + (typeof x === "string" ? x : JSON.stringify(x)).length, 0) / 2.5);

export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;    // per recording: five minutes at 128 kbit/s (the recorder asks for 48); not a measure of its length
export const MIN_AUDIO_BYTES = 1000;               // less is an empty container, not a recording (the recorder refuses under 2000)
/**
 * The longest answer a question allows is 300 seconds (app.check_questions);
 * the recorder may overrun by a moment. A file that measures longer is not
 * from the recorder and is never sent. Audio is 32 tokens a second.
 */
export const MAX_AUDIO_SECONDS = 300, GRACE_SECONDS = 5, TOKENS_PER_SECOND = 32;

export type Heard = { bytes: Uint8Array; mime: string; seconds: number };
/** The recording with its real length and format, or why it is not sent to anyone. */
export function openRecording(file: Uint8Array | null): Heard | { why: Flag } {
  if (!file || file.byteLength < MIN_AUDIO_BYTES) return { why: "no_audio" };
  if (file.byteLength > MAX_AUDIO_BYTES) return { why: "audio_too_long" };
  // its length and format come from the file itself, never from its name or size
  const rec = measureRecording(file);
  if (!rec) return { why: "unassessable" };
  if (rec.seconds > MAX_AUDIO_SECONDS + GRACE_SECONDS) return { why: "audio_too_long" };
  return { bytes: file, mime: rec.mime, seconds: rec.seconds };
}

const base64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
export const picturePart = (p: PictureFile): Part => ({ inlineData: { mimeType: p.mime, data: base64(p.bytes) } });
export const audioPart = (h: Heard): Part => ({ inlineData: { mimeType: h.mime, data: base64(h.bytes) } });

const REASONING = 1024, WRITTEN_OUTPUT = 2000, SEEN_OUTPUT = 2600, SPOKEN_OUTPUT = 3500;

/** What a written answer is marked with: the rubric's prompt, one call, the server's own checks. Used for both kinds of writing. */
function markWritten(model: string, set: string) {
  return async (a: WrittenAnswer, s: Services, call: Caller): Promise<Marked> => {
    const flags = new Set<Flag>(), task = ieltsTask(a.task);
    if (injectionSuspected(a.answer)) flags.add("suspected_injection");
    const p = writingPrompt({ set, task, prompt: a.prompt, answer: a.answer, level: a.level, passage: a.passage }, newNonce());
    const schema = outputSchema(task, set);
    const data = await call({
      model, input: textTokens(p.system + p.user + JSON.stringify(schema)), audio: 0, output: WRITTEN_OUTPUT + REASONING,
      send: () => s.generateJson([{ text: p.user }], schema, { feature: a.feature, model, system: p.system, temperature: 0.1, maxOutput: WRITTEN_OUTPUT, reasoningBudget: REASONING }),
    });
    const c = checkItem("open", data, { prompt: a.prompt, answer: a.answer, task, set, audio: false, material: !!a.passage?.trim() });
    if ("error" in c) throw new InvalidOutput(c.error);
    c.flags.forEach((f) => flags.add(f));
    return { item: c.item, flags: [...flags] };
  };
}
export const writingAssessor = (model: string, set: string): WritingAssessor => ({ kind: "writing", models: [model], mark: markWritten(model, set) });
export const homeworkMarker = (model: string, set: string): HomeworkMarker => ({ kind: "homework", models: [model], mark: markWritten(model, set) });

/**
 * The same marking with the task's pictures: the same rubric, call limits and
 * checks, plus the picture rules (visual.ts). An answer without a picture is
 * asked exactly as markWritten asks it.
 */
function markSeen(model: string, set: string) {
  const plain = markWritten(model, set);
  return async (a: WrittenAnswer, s: Services, call: Caller): Promise<Marked> => {
    const pictures = a.pictures ?? [];
    if (!pictures.length) return plain(a, s, call);
    const flags = new Set<Flag>(), task = ieltsTask(a.task), t1 = task === "writing_academic_t1";
    if (injectionSuspected(a.answer)) flags.add("suspected_injection");
    const p = writingPrompt({ set, task, prompt: a.prompt, answer: a.answer, level: a.level, passage: [a.passage, "The visual itself is attached."].filter(Boolean).join("\n") }, newNonce());
    const system = p.system + visualRules(pictures.length, t1), schema = withVisual(outputSchema(task, set));
    const data = await call({
      model, input: textTokens(system + p.user + JSON.stringify(schema)) + pictures.length * PICTURE_TOKENS, audio: 0, output: SEEN_OUTPUT + REASONING,
      send: () => s.generateJson([...pictures.map(picturePart), { text: p.user }], schema, { feature: a.feature, model, system, temperature: 0.1, maxOutput: SEEN_OUTPUT, reasoningBudget: REASONING }),
    });
    const v = checkVisual(data, { prompt: a.prompt, answer: a.answer, t1 });
    if ("error" in v) throw new InvalidOutput(v.error);
    if (!v.seen) return unmarked(...v.flags);
    const c = checkItem("open", data, { prompt: a.prompt, answer: a.answer, task, set, audio: false, material: true });
    if ("error" in c) throw new InvalidOutput(c.error);
    [...v.flags, ...c.flags].forEach((f) => flags.add(f));
    return { item: c.item && { ...c.item, visual: v.seen }, flags: [...flags] };
  };
}
export const seeingWriter = (model: string, set: string): WritingAssessor => ({ kind: "writing", models: [model], sees: true, mark: markSeen(model, set) });
export const seeingHomework = (model: string, set: string): HomeworkMarker => ({ kind: "homework", models: [model], sees: true, mark: markSeen(model, set) });

/** One model hears the recording and marks everything in one answer (release assess-2026-12.2). */
export function oneStepSpeaking(model: string, set: string): SpeakingAssessor {
  return {
    kind: "speaking", models: [model],
    mark: async (a, s, call) => {
      const rec = openRecording(a.file);
      if ("why" in rec) return unmarked(rec.why);
      const audio = Math.ceil(rec.seconds * TOKENS_PER_SECOND), task = ieltsTask(a.task);
      const p = speakingPrompt({ set, task, prompt: a.prompt, level: a.level }, newNonce());
      const schema = outputSchema(task, set);
      const data = await call({
        model, input: textTokens(p.system + p.user + JSON.stringify(schema)) + audio, audio, output: SPOKEN_OUTPUT + REASONING,
        send: () => s.generateJson([{ text: p.user }, audioPart(rec)], schema, { feature: a.feature, model, system: p.system, temperature: 0.1, maxOutput: SPOKEN_OUTPUT, reasoningBudget: REASONING }),
      });
      const c = checkItem("speak", data, { prompt: a.prompt, answer: null, task, set, audio: true, material: false });
      if ("error" in c) throw new InvalidOutput(c.error);
      const flags = new Set<Flag>(c.flags);
      if (injectionSuspected(c.item?.transcript ?? "")) flags.add("suspected_injection");
      return { item: c.item, flags: [...flags] };
    },
  };
}
