import "server-only";
import { AiFailed, AiUnavailable, type Usage } from "./gemini.ts";
import { cutAtPauses, readWav, writeWav } from "../assessment/speech/wav.ts";

/**
 * Azure Speech, pronunciation assessment without a reference text (REST, no
 * SDK). Used only as evidence by a calibration candidate; the app itself
 * never calls it. Server-only.
 *
 *   AZURE_SPEECH_KEY, AZURE_SPEECH_REGION   the Speech resource
 *   AZURE_SPEECH_PRIVACY=confirmed          somebody checked on the resource that
 *                                           logging is off; without it nothing is sent
 *   AZURE_SPEECH_BASE_URL                   only for local testing
 *
 * Azure is paid outside OpenRouter, so its limits are ours alone: every call
 * is registered first like any other, and its price is the list price per
 * second kept in the database (0091), because the answer names none.
 */
const env = (name: string) => (process.env[name] ?? "").trim() || undefined;
export const azureConfigured = () => Boolean(env("AZURE_SPEECH_KEY") && /^[a-z0-9]{3,30}$/.test(env("AZURE_SPEECH_REGION") ?? "") && env("AZURE_SPEECH_PRIVACY")?.toLowerCase() === "confirmed");

/** The service takes 30 seconds at most with pronunciation assessment. */
const PIECE_SECONDS = 28;
const TICKS = 1e7;   // times are in units of 100 nanoseconds
const ASSESS = Buffer.from(JSON.stringify({ ReferenceText: "", GradingSystem: "HundredMark", Granularity: "Phoneme", Dimension: "Comprehensive", EnableProsodyAssessment: "True" })).toString("base64");
const SCORES = { AccuracyScore: "accuracy", FluencyScore: "fluency", ProsodyScore: "prosody" } as const;

type AzureWord = { Word?: string; Offset?: number; Duration?: number; AccuracyScore?: number; ErrorType?: string; PronunciationAssessment?: { AccuracyScore?: number; ErrorType?: string } };
type AzureBest = { Display?: string; Lexical?: string; Confidence?: number; Words?: AzureWord[]; PronunciationAssessment?: Record<string, number> } & Partial<Record<keyof typeof SCORES, number>>;
export type AzurePhrase = { text: string; confidence: number | null; scores: Record<string, number>; words: { text: string; start: number; end: number; accuracy: number | null; error: string | null }[] };

function phrase(b: AzureBest, from: number): AzurePhrase {
  const scores: Record<string, number> = {};
  for (const [k, name] of Object.entries(SCORES)) { const v = b[k as keyof typeof SCORES] ?? b.PronunciationAssessment?.[k]; if (typeof v === "number") scores[name] = v; }
  return {
    text: String(b.Lexical ?? b.Display ?? ""), confidence: b.Confidence ?? null, scores,   // Lexical: as said, without tidied numbers and punctuation
    words: (b.Words ?? []).map((w) => ({
      text: String(w.Word ?? ""), start: from + (w.Offset ?? 0) / TICKS, end: from + ((w.Offset ?? 0) + (w.Duration ?? 0)) / TICKS,
      accuracy: w.AccuracyScore ?? w.PronunciationAssessment?.AccuracyScore ?? null, error: w.ErrorType ?? w.PronunciationAssessment?.ErrorType ?? null,
    })),
  };
}

/** One recording (16-bit mono WAV), in pieces when it is long. The usage is the seconds really sent, in audio tokens. */
export async function analyseSpeech(wav: Uint8Array, { model }: { model: string }): Promise<{ data: { phrases: AzurePhrase[] }; usage: Usage }> {
  if (!azureConfigured()) throw new AiUnavailable("AI is not configured yet.", "ai_unconfigured");
  const w = readWav(wav);
  if (!w) throw new AiUnavailable("The AI could not process this recording.", "ai_bad_request");
  const base = process.env.AZURE_SPEECH_BASE_URL || `https://${env("AZURE_SPEECH_REGION")}.stt.speech.microsoft.com`;
  const phrases: AzurePhrase[] = [];
  let sent = 0;
  const usage = (unknown = false): Usage => { const audio = Math.ceil(sent * 32); return { model, prompt: audio, completion: 0, reasoning: 0, audio, cost: null, ...(unknown && { unknown }) }; };
  for (const piece of cutAtPauses(w, PIECE_SECONDS)) {
    const seconds = piece.wav.samples.length / w.rate;
    let res: Response;
    try {
      res = await fetch(`${base}/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`, {
        method: "POST", signal: AbortSignal.timeout(55_000), body: Buffer.from(writeWav(piece.wav)),
        headers: { "Ocp-Apim-Subscription-Key": env("AZURE_SPEECH_KEY")!, "Content-Type": `audio/wav; codecs=audio/pcm; samplerate=${w.rate}`, Accept: "application/json", "Pronunciation-Assessment": ASSESS },
      });
    } catch (e) {
      sent += seconds;   // perhaps billed: never counted as free
      throw new AiFailed("Could not reach the AI service.", e instanceof Error && e.name === "TimeoutError" ? "ai_timeout" : "ai_busy", usage(true));
    }
    if (!res.ok) {
      console.error("Azure Speech error", res.status);
      const code = res.status === 401 || res.status === 403 ? "ai_auth" : res.status === 429 || res.status >= 500 ? "ai_busy" : "ai_bad_request";
      const message = "The AI service had a problem. Try again shortly.";
      // earlier pieces of this recording are on the bill; a refusal of the first one is free
      throw sent > 0 || res.status >= 500 ? new AiFailed(message, code, usage(res.status >= 500)) : new AiUnavailable(message, code);
    }
    sent += seconds;
    const d = (await res.json().catch(() => null)) as { RecognitionStatus?: string; NBest?: AzureBest[] } | null;
    if (!d) throw new AiFailed("The AI returned an unreadable answer. Try again.", "ai_unreadable", usage());
    if (d.RecognitionStatus === "Success" && d.NBest?.[0]) phrases.push(phrase(d.NBest[0], piece.from));
    else if (!["Success", "NoMatch", "InitialSilenceTimeout", "BabbleTimeout", "EndOfDictation"].includes(d.RecognitionStatus ?? "")) throw new AiFailed("The AI service had a problem. Try again shortly.", "ai_busy", usage());
  }
  return { data: { phrases }, usage: usage() };
}
