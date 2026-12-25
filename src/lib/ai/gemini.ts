import "server-only";
import { toGoogleSchema } from "./google-schema";

/**
 * Minimal LLM client for structured JSON (REST, no SDK). Server-only: keys
 * never reach the browser.
 *
 * Provider is chosen by which key is configured:
 *   OPENROUTER_API_KEY  → OpenRouter (model OPENROUTER_MODEL, default google/gemini-3.7-flash)
 *   GEMINI_API_KEY      → Google Gemini API (model GEMINI_MODEL, default gemini-3.7-flash)
 * OPENROUTER_BASE_URL / GEMINI_BASE_URL exist only for local testing.
 */
/** Why a request failed, for the assessment queue (retry, hold or give up). */
export type AiErrorCode = "ai_unconfigured" | "ai_credits" | "ai_busy" | "ai_timeout" | "ai_auth" | "ai_bad_request"
  | "ai_too_long" | "ai_unreadable" | "ai_error";
export class AiUnavailable extends Error {
  readonly code: AiErrorCode;
  /** The provider may have charged for the call, but nobody can say how much (a timeout, a lost connection). */
  readonly chargeUnknown: boolean;
  constructor(message: string, code: AiErrorCode = "ai_error", chargeUnknown = false) { super(message); this.code = code; this.chargeUnknown = chargeUnknown; }
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
/**
 * Token economy: reasoning is billed as output even when hidden, so every
 * call caps it (reasoningBudget) and caps the whole answer (maxOutput).
 */
type Opts = { system?: string; temperature?: number; maxOutput: number; reasoningBudget?: number };
/**
 * Token counts as the provider reports them. prompt includes audio tokens and
 * completion includes reasoning tokens. cost is the provider's own figure
 * (OpenRouter), null when it reports none (Gemini API). unknown: part of the
 * charge cannot be known, so the request keeps its whole reservation.
 */
export type Usage = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; unknown?: boolean };
/**
 * The highest price (US dollars per million tokens) accepted from OpenRouter:
 * above it the request is refused before it runs, and costs nothing. This is
 * what makes a reservation a ceiling: 7,500 tokens in and 5,000 out at these
 * prices are $0.05, the block app.ai_reservation counts in (0082). A dearer
 * model needs a change here and there. OpenRouter does not say whether this
 * limits the price of audio input, so AUDIO_PRICE covers that.
 */
export const MAX_PRICE = { prompt: 2, completion: 7 };
/**
 * The highest price of audio input (US dollars per million tokens) a
 * reservation assumes: app.ai_reservation (0083) uses the same figure. An
 * assumption, not a limit the provider enforces and not a price we checked:
 * read the price of audio before choosing another model.
 */
export const AUDIO_PRICE = 7;
export type AiResult<T> = { data: T; usage: Usage };

const provider = () => (process.env.OPENROUTER_API_KEY ? "openrouter" : process.env.GEMINI_API_KEY ? "google" : null);
export const aiConfigured = () => provider() !== null;
/** The model requests will go to, and whether the provider reports each request's cost. */
export const aiModel = () => provider() === "openrouter"
  ? { model: process.env.OPENROUTER_MODEL || "google/gemini-3.7-flash", costReported: true }
  : { model: process.env.GEMINI_MODEL || "gemini-3.7-flash", costReported: false };

/** A request the provider answered (and billed) but whose answer was unusable. */
export class AiFailed extends AiUnavailable {
  readonly usage: Usage;
  constructor(message: string, code: AiErrorCode, usage: Usage) { super(message, code); this.usage = usage; }
}

function parse<T>(text: string | undefined | null): T {
  if (!text) throw new AiUnavailable("The AI returned nothing. Try again or rephrase.", "ai_unreadable");
  const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(clean) as T; } catch { throw new AiUnavailable("The AI returned an unreadable answer. Try again.", "ai_unreadable"); }
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, signal: AbortSignal.timeout(55_000), body: JSON.stringify(body) })
    .catch((e: unknown) => {
      throw e instanceof Error && e.name === "TimeoutError"
        ? new AiUnavailable("The AI took too long. Try a shorter document or fewer questions.", "ai_timeout", true)
        : new AiUnavailable("Could not reach the AI service.", "ai_busy", true);
    });
}

async function failure(res: Response): Promise<never> {
  const detail = (await res.text().catch(() => "")).slice(0, 300);
  if (res.status === 402) throw new AiUnavailable("AI credits have run out. Top up the AI account and try again.", "ai_credits");
  if (res.status === 429) throw new AiUnavailable("The AI service is busy. Try again in a minute.", "ai_busy");
  if (res.status === 401 || res.status === 403) { console.error("AI auth error", res.status, detail); throw new AiUnavailable("The AI key was rejected. Check the key in the hosting settings.", "ai_auth"); }
  if (res.status >= 400 && res.status < 500) { console.error("AI request error", res.status, detail); throw new AiUnavailable("The AI could not process this request. Check the file and try again.", "ai_bad_request"); }
  throw new AiUnavailable("The AI service had a problem. Try again shortly.", "ai_busy", GATEWAY_TIMEOUT(res.status));
}

/** A gateway that stopped waiting: the model may still have run, so this is never repeated within one request. */
const GATEWAY_TIMEOUT = (status: number) => status === 504 || status === 524;
const again = (status: number, attempt: number) => attempt === 0 && (status === 429 || status >= 500) && !GATEWAY_TIMEOUT(status);

/** The body of an answered (billed) request; one that breaks off has an unknown charge. */
async function readJson<T>(res: Response): Promise<T> {
  try { return (await res.json()) as T; }
  catch { throw new AiUnavailable("The AI returned an unreadable answer. Try again.", "ai_unreadable", true); }
}

const AUDIO_FORMAT: Record<string, string> = {
  "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/webm": "webm",
};

async function viaOpenRouter<T>(parts: Part[], schema: Record<string, unknown>, opts: Opts): Promise<AiResult<T>> {
  const base = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai";
  const content = parts.map((p) => {
    if ("text" in p) return { type: "text", text: p.text };
    // audio goes as input_audio with a format name (m4a, ogg, mp3, wav, webm)
    const audio = AUDIO_FORMAT[p.inlineData.mimeType];
    if (audio) return { type: "input_audio", input_audio: { data: p.inlineData.data, format: audio } };
    const url = `data:${p.inlineData.mimeType};base64,${p.inlineData.data}`;
    return p.inlineData.mimeType === "application/pdf"
      ? { type: "file", file: { filename: "worksheet.pdf", file_data: url } }
      : { type: "image_url", image_url: { url } };
  });
  const model = process.env.OPENROUTER_MODEL || "google/gemini-3.7-flash";
  const budget = opts.reasoningBudget ?? 1024;
  const body = {
    model,
    messages: [...(opts.system ? [{ role: "system", content: opts.system }] : []), { role: "user", content }],
    temperature: opts.temperature ?? 0.4,
    response_format: { type: "json_schema", json_schema: { name: "assignment", strict: false, schema } },
    max_tokens: opts.maxOutput + budget,
    reasoning: { max_tokens: budget, exclude: true },
    usage: { include: true },
    provider: { require_parameters: true, max_price: MAX_PRICE },
  };
  const headers = { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "HTTP-Referer": "https://app.linguabc.xyz", "X-Title": "Jamy" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post(`${base}/api/v1/chat/completions`, headers, body);
    if (res.ok) {
      const data = await readJson<{
        choices?: { message?: { content?: string }; finish_reason?: string }[]; error?: { message?: string };
        usage?: {
          prompt_tokens?: number; completion_tokens?: number; cost?: number;
          prompt_tokens_details?: { audio_tokens?: number }; completion_tokens_details?: { reasoning_tokens?: number };
        }; model?: string;
      }>(res);
      if (data.error) { console.error("OpenRouter error", data.error.message); throw new AiUnavailable("The AI service had a problem. Try again shortly.", "ai_busy"); }
      const u = data.usage ?? {};
      const usage: Usage = {
        model: data.model ?? model, prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0,
        reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0, audio: u.prompt_tokens_details?.audio_tokens ?? 0,
        cost: typeof u.cost === "number" ? u.cost : null,
      };
      if (data.choices?.[0]?.finish_reason === "length") throw new AiFailed("This is too much for one assignment. Split the document or ask for fewer questions.", "ai_too_long", usage);
      try { return { data: parse<T>(data.choices?.[0]?.message?.content), usage }; }
      catch (e) { throw e instanceof AiUnavailable ? new AiFailed(e.message, e.code, usage) : e; }
    }
    if (again(res.status, attempt)) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    return failure(res);
  }
  throw new AiUnavailable("The AI service is busy. Try again in a minute.", "ai_busy");
}

async function viaGoogle<T>(parts: Part[], schema: Record<string, unknown>, opts: Opts): Promise<AiResult<T>> {
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const model = process.env.GEMINI_MODEL || "gemini-3.7-flash";
  const body = {
    ...(opts.system && { systemInstruction: { parts: [{ text: opts.system }] } }),
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json", responseSchema: toGoogleSchema(schema), temperature: opts.temperature ?? 0.4,
      maxOutputTokens: opts.maxOutput + (opts.reasoningBudget ?? 1024),
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post(`${base}/v1beta/models/${model}:generateContent`, { "x-goog-api-key": process.env.GEMINI_API_KEY! }, body);
    if (res.ok) {
      const data = await readJson<{
        candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
        usageMetadata?: {
          promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number;
          promptTokensDetails?: { modality?: string; tokenCount?: number }[];
        };
      }>(res);
      const u = data.usageMetadata ?? {};
      const usage: Usage = {
        model, prompt: u.promptTokenCount ?? 0, completion: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
        reasoning: u.thoughtsTokenCount ?? 0,
        audio: (u.promptTokensDetails ?? []).filter((d) => d.modality === "AUDIO").reduce((n, d) => n + (d.tokenCount ?? 0), 0),
        cost: null,
      };
      if (data.candidates?.[0]?.finishReason === "MAX_TOKENS") throw new AiFailed("This is too much for one assignment. Split the document or ask for fewer questions.", "ai_too_long", usage);
      try { return { data: parse<T>(data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("")), usage }; }
      catch (e) { throw e instanceof AiUnavailable ? new AiFailed(e.message, e.code, usage) : e; }
    }
    if (again(res.status, attempt)) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    return failure(res);
  }
  throw new AiUnavailable("The AI service is busy. Try again in a minute.", "ai_busy");
}

/** Ask the configured model for JSON matching `schema` (standard JSON Schema). */
export async function generateJson<T>(parts: Part[], schema: Record<string, unknown>, opts: Opts): Promise<AiResult<T>> {
  const p = provider();
  if (!p) throw new AiUnavailable("AI is not configured yet. Add an AI key in the hosting settings.", "ai_unconfigured");
  return p === "openrouter" ? viaOpenRouter<T>(parts, schema, opts) : viaGoogle<T>(parts, schema, opts);
}
