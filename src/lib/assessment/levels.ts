/**
 * Marks for work that is no IELTS task, by CEFR level: General English from
 * A1 to C2. Four criteria, each 0 to 5, where 3 is "does what this level
 * asks". The same answer is worth more at A1 than at B2, because the level
 * says what to expect. Never an IELTS band, and never converted to one.
 *
 * Jamy's own wording, informed by what the CEFR levels mean; it does not
 * quote the CEFR descriptors. The database holds the names and checks the
 * arithmetic (app.level_criteria, app.level_item, 0102).
 *
 * LEVEL_SET is published with a release (release.ts) and immutable from
 * then on, like the IELTS rubrics: the marker's prompt is built from this
 * file. tests/ts/homework-levels.test.mjs pins it. Pure, no imports with
 * side effects.
 */
import type { Level } from "../ai/draft.ts";

export const LEVEL_SET = "2.0.0";
export const LEVEL_POLICY = "jamy-level-1.0.0";
export type LevelTask = "writing_level" | "speaking_level";
export const levelTask = (type: "open" | "speak"): LevelTask => (type === "speak" ? "speaking_level" : "writing_level");

export const LEVEL_CRITERIA = {
  open: ["Task completion", "Organisation", "Vocabulary", "Grammar and spelling"],
  speak: ["Task completion", "Fluency", "Vocabulary and grammar", "Pronunciation"],
} as const;

/** What a mark means at any level (translated in the UI). */
export const MARK_LABEL: Readonly<Record<number, string>> = {
  5: "better than this level asks", 4: "good for this level", 3: "what this level asks", 2: "partly there", 1: "far from this level yet", 0: "nothing to mark",
};

/** What the marker looks for in each criterion. */
export const LEVEL_LOOK_FOR: Readonly<Record<string, string>> = {
  "Task completion": "Does the answer do what the question asks, all of it, at about the length asked?",
  Organisation: "Can a reader follow it? Linking words and paragraphs only as far as the level uses them.",
  Vocabulary: "Is there enough of the vocabulary of this level, and is it used and formed rightly?",
  "Grammar and spelling": "How well are the structures of this level controlled? Mistakes in structures above the level cost nothing.",
  Fluency: "Does the speaker keep going at a pace natural for the level? Pauses to think are normal at the lower levels.",
  "Vocabulary and grammar": "Is there enough language of this level, and is it used rightly? Mistakes in structures above the level cost nothing.",
  Pronunciation: "Is it easy to understand? An accent is never a fault. Judge it only from the recording.",
};

/** What a 3 looks like: shown to the mentor (translated in the UI) and given to the AI. */
export const LEVEL_EXPECTS: Readonly<Record<Level, { open: string; speak: string }>> = {
  A1: {
    open: "Short simple sentences about the student and everyday life. Common words, mostly present forms. Many small mistakes are normal; the meaning is clear.",
    speak: "Single words, phrases and very short sentences about familiar things. Long pauses are normal. A patient listener understands.",
  },
  A2: {
    open: "Simple sentences joined with and, but, because. Everyday vocabulary, present and past forms, going to. Basic mistakes are common, but the message gets across.",
    speak: "A few linked simple sentences about daily life, past events and plans. Pauses and restarts are normal. Usually easy to understand.",
  },
  B1: {
    open: "Connected text in simple paragraphs on familiar topics, with reasons. Enough words for the topic; common tenses mostly right; mistakes seldom hide the meaning.",
    speak: "Keeps going on familiar topics, gives reasons and tells a story. Pauses to plan. The common tenses are mostly right. Clear, with some wrong sounds.",
  },
  B2: {
    open: "Clear, detailed text with well-organised paragraphs and developed arguments. A good range of words; complex sentences tried and mostly right; mistakes don't mislead.",
    speak: "Speaks at length with few long pauses, explains and defends a view. A good range of words and structures. Clear pronunciation and natural stress.",
  },
  C1: {
    open: "Well-structured text on a complex subject, in a style that fits the reader. Precise vocabulary and collocation; a wide range of structures; mistakes are rare.",
    speak: "Fluent and spontaneous, with few searches for words. Ideas are developed and rounded off. Flexible language; stress and intonation carry meaning.",
  },
  C2: {
    open: "Smooth, convincing text in exactly the right style, with fine shades of meaning. Idiomatic and exact; complex grammar controlled throughout.",
    speak: "Effortless, precise and natural, also on difficult subjects. Fine shades of meaning, idiom and emphasis. Consistent control.",
  },
};

/** The length to ask for in writing (words) and speaking (seconds of recording). */
export const WRITE_WORDS: Readonly<Record<Level, readonly [number, number]>> = { A1: [20, 40], A2: [40, 70], B1: [80, 120], B2: [140, 190], C1: [200, 250], C2: [250, 320] };
export const SPEAK_SECONDS: Readonly<Record<Level, number>> = { A1: 30, A2: 60, B1: 60, B2: 120, C1: 180, C2: 180 };

const EVERY_LEVEL = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const asLevel = (v: unknown): Level => EVERY_LEVEL.find((l) => l === v) ?? "B1";

/** The percentage of a set of marks out of 5, as app.level_item: one division of whole numbers. */
export const levelPercent = (marks: number[]): number | null => {
  if (!marks.length) return null;
  const halves = marks.reduce((a, b) => a + Math.round(b * 2), 0) * 1000;
  return Math.floor((2 * halves + marks.length) / (2 * marks.length)) / 100;
};
