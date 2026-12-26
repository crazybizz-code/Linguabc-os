/**
 * What a recording shows, gathered before anything is judged. Pure.
 *
 * Pronunciation is judged from the recording by something that heard it, or
 * by nobody: `pronunciation.band` is null unless an audio model gave one, and
 * a speech service's scores (accuracy, prosody, ...) stay what they are. They
 * measure closeness to a reference accent, not how easy a student is to
 * understand, so they are shown as evidence and never turned into a band.
 */
import { wordCount } from "../text.ts";

export type SpokenWord = { text: string; start: number; end: number };   // seconds
export type SpeechEvidence = {
  provider: "azure" | "audio_model";
  model: string;
  transcript: string;
  seconds: number;
  /** Null when the provider gives no times. */
  words: SpokenWord[] | null;
  pronunciation: {
    /** From the recording, by a model that heard it; null: nobody judged it. */
    band: number | null;
    comment: string;
    /** A speech service's own 0-100 scores. Evidence for a mentor; never a band. */
    scores: Record<string, number> | null;
    /** Words that were hard to understand. */
    unclear: string[];
  };
  /** What was heard about the delivery (hesitation, speed, restarts), for judging fluency. */
  delivery: string[];
};

const LONG_PAUSE = 1;   // seconds

/** Measured facts about the delivery, from times where there are any. */
export function deliveryFacts(e: SpeechEvidence): string[] {
  const n = wordCount(e.transcript), out = [`${n} words in ${Math.round(e.seconds)} seconds (${e.seconds > 0 ? Math.round((n * 60) / e.seconds) : 0} words a minute, pauses included)`];
  if (e.words?.length) {
    const gaps = e.words.slice(1).map((w, i) => w.start - e.words![i].end).filter((g) => g >= LONG_PAUSE);
    out.push(gaps.length ? `${gaps.length} pauses of a second or more, the longest ${Math.max(...gaps).toFixed(1)} seconds` : "no pause of a second or more");
    if (e.words[0].start >= 2) out.push(`speech starts after ${e.words[0].start.toFixed(1)} seconds`);
  }
  return [...out, ...e.delivery];
}
