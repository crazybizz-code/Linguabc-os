import "server-only";
import { toGoogleSchema } from "./google-schema.ts";
import { draftModel, geminiKey, isMarking, isPrivate, openRouterKey, providerFor, type AiFeature, type DraftFeature } from "./features.ts";
import { routeOf, type Route, type Takes } from "./routes.ts";
import { strictHosts } from "./zdr.ts";

/**
 * Minimal LLM client for structured JSON (REST, no SDK). Server-only: keys
 * never reach the browser.
 *
 * Every request names its feature, which decides the key, the model and the
 * privacy rules (./features.ts). OpenRouter is used when the feature has a
 * key for it; GEMINI_API_KEY is the alternative for drafting only.
 * OPENROUTER_BASE_URL / GEMINI_BASE_URL exist only for local testing.
 */
/** Why a request failed, for the assessment queue (retry, hold or give up). */
export type AiErrorCode = "ai_unconfigured" | "ai_credits" | "ai_busy" | "ai_timeout" | "ai_auth" | "ai_bad_request"
  | "ai_too_long" | "ai_unreadable" | "ai_error";
export class AiUnavailable extends Error {
  readonly code: AiErrorCode;
  /** The provider may have charged for the call, but nobody can say how much (a timeout, a lost connection). */
  readonly chargeUnknown: boolean;
  /** The provider's id of the answer, if it gave one. */
  readonly ref?: string;
  constructor(message: string, code: AiErrorCode = "ai_error", chargeUnknown = false, ref?: string) { super(message); this.code = code; this.chargeUnknown = chargeUnknown; this.ref = ref; }
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
/**
 * Token economy: reasoning is billed as output even when hidden, so every
 * call caps it (reasoningBudget) and caps the whole answer (maxOutput).
 */
type Opts = { feature: AiFeature; /** Marking: the engine release's model. */ model?: string; system?: string; temperature?: number; maxOutput: number; reasoningBudget?: number };
/**
 * Token counts as the provider reports them. prompt includes audio tokens and
 * completion includes reasoning tokens. cost is the provider's own figure
 * (OpenRouter), null when it reports none (Gemini API). unknown: part of the
 * charge cannot be known, so the request keeps its whole reservation. ref: the
 * provider's id of the answer, with which the real charge can be read later.
 */
export type Usage = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; unknown?: boolean; ref?: string; /** How often it was sent: 2 after one refusal, which is free. */ tries?: number };
/**
 * The highest price (US dollars per million tokens) accepted from OpenRouter:
 * above it the request is refused before it runs, and costs nothing. This is
 * what makes a reservation a ceiling: 7,500 tokens in and 5,000 out at these
 * prices are $0.05, the block app.ai_reservation counts in (0082). A dearer
 * model has its own maximum (./routes.ts) and a price in the database (0091),
 * which the reservation then uses. OpenRouter does not say whether this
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

/** Marking takes the model it is given; there is no default to fall back to. */
function modelOf(opts: Opts): string {
  if (!isMarking(opts.feature)) return draftModel(opts.feature as DraftFeature).model;
  if (!opts.model) throw new AiUnavailable("AI is not configured yet.", "ai_unconfigured");
  return opts.model;
}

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
  if (res.status === 503) { console.error("AI unavailable", detail); throw new AiUnavailable("The AI service had a problem. Try again shortly.", "ai_busy"); }
  if (res.status === 401 || res.status === 403) { console.error("AI auth error", res.status, detail); throw new AiUnavailable("The AI key was rejected. Check the key in the hosting settings.", "ai_auth"); }
  // nobody may take this request: privacy, price or model. Never sent somewhere else instead.
  if (res.status === 404) { console.error("AI: no provider allowed", detail); throw new AiUnavailable(NO_HOST, "ai_unconfigured"); }
  if (res.status >= 400 && res.status < 500) { console.error("AI request error", res.status, detail); throw new AiUnavailable("The AI could not process this request. Check the file and try again.", "ai_bad_request"); }
  // any other 5xx: the model may have run before something behind it broke
  throw new AiUnavailable("The AI service had a problem. Try again shortly.", "ai_busy", true, res.headers.get("x-generation-id") ?? undefined);
}

/**
 * Only a refusal is asked again within one request: too many requests (429),
 * or nobody to take it (503). Neither ran the model. After any other failure
 * the first call may be on the bill, and a second one would be a second charge.
 */
const again = (status: number, attempt: number) => attempt === 0 && (status === 429 || status === 503);
/** Dollars as the database stores them (six decimals), rounded up: a smaller figure would reach it as "1e-7". */
const dollars = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.ceil(n * 1e6 - 1e-6) / 1e6 : null);

/** The body of an answered (billed) request; one that breaks off has an unknown charge. */
async function readJson<T>(res: Response): Promise<T> {
  try { return (await res.json()) as T; }
  catch { throw new AiUnavailable("The AI returned an unreadable answer. Try again.", "ai_unreadable", true, res.headers.get("x-generation-id") ?? undefined); }
}

const AUDIO_FORMAT: Record<string, string> = {
  "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/webm": "webm",
};

const NO_HOST = "No AI service meets the privacy and price rules for this work. Tell Jamy.";
const kindOf = (p: Part): Takes => "text" in p ? "text" : AUDIO_FORMAT[p.inlineData.mimeType] ? "audio" : p.inlineData.mimeType === "application/pdf" ? "file" : "image";

/**
 * The hosts one request may use. Personal work: only a model we know, and only
 * those of its hosts that keep nothing right now; without one, nothing is sent.
 */
async function hostsFor(feature: AiFeature, model: string): Promise<{ route: Route | null; hosts: readonly string[] | null }> {
  const route = routeOf(model);
  if (!isPrivate(feature)) return { route, hosts: route?.hosts ?? null };
  const hosts = route ? await strictHosts(route) : [];
  if (!hosts.length) {
    console.error("AI: no zero-retention host for", model);
    throw new AiUnavailable(NO_HOST, "ai_unconfigured");
  }
  return { route, hosts };
}

/** Can this feature's request be sent at all? Asked before anything is registered or reserved. */
export async function aiReady(feature: AiFeature, model?: string): Promise<boolean> {
  const p = providerFor(feature);
  if (p !== "openrouter") return p !== null;
  try { await hostsFor(feature, modelOf({ feature, model, maxOutput: 0 })); return true; } catch { return false; }
}

async function viaOpenRouter<T>(parts: Part[], schema: Record<string, unknown>, opts: Opts): Promise<AiResult<T>> {
  const base = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai";
  const model = modelOf(opts);
  const { route, hosts } = await hostsFor(opts.feature, model);
  if (route && !parts.every((p) => route.takes.includes(kindOf(p)))) {
    console.error("AI: this model cannot read such a file", model);
    throw new AiUnavailable("The AI service in use cannot read this kind of file. Tell Jamy.", "ai_unconfigured");
  }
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
  const budget = opts.reasoningBudget ?? 1024;
  const body = {
    model,
    messages: [...(opts.system ? [{ role: "system", content: opts.system }] : []), { role: "user", content }],
    ...((route?.temperature ?? true) && { temperature: opts.temperature ?? 0.4 }),
    response_format: { type: "json_schema", json_schema: { name: "assignment", strict: false, schema } },
    [route?.cap ?? "max_tokens"]: opts.maxOutput + budget,   // the answer and the reasoning together
    ...(route?.reasoning !== null && { reasoning: route?.reasoning === "effort" ? { effort: "low", exclude: true } : { max_tokens: budget, exclude: true } }),
    usage: { include: true },
    // these hold for every provider OpenRouter may choose or fall back to; with none left it answers 404
    provider: { require_parameters: true, max_price: route?.maxPrice ?? MAX_PRICE, ...(hosts && { only: hosts }), data_collection: "deny", ...(isPrivate(opts.feature) && { zdr: true }) },
    // the model reads the PDF itself: the alternative is a paid text reader at a third company
    ...(content.some((c) => c.type === "file") && { plugins: [{ id: "file-parser", pdf: { engine: "native" } }] }),
  };
  const headers = { Authorization: `Bearer ${openRouterKey(opts.feature)}`, "HTTP-Referer": "https://app.linguabc.xyz", "X-Title": "Jamy" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post(`${base}/api/v1/chat/completions`, headers, body);
    if (res.ok) {
      const data = await readJson<{
        id?: string; choices?: { message?: { content?: string }; finish_reason?: string; error?: { message?: string } }[]; error?: { message?: string };
        usage?: {
          prompt_tokens?: number; completion_tokens?: number; cost?: number; is_byok?: boolean; cost_details?: { upstream_inference_cost?: number | null };
          prompt_tokens_details?: { audio_tokens?: number }; completion_tokens_details?: { reasoning_tokens?: number };
        }; model?: string;
      }>(res);
      const u = data.usage ?? {};
      // with our own provider key, OpenRouter's figure is only its fee: the provider's bill comes on top
      const upstream = u.is_byok ? dollars(u.cost_details?.upstream_inference_cost) : 0, fee = dollars(u.cost);
      const usage: Usage = {
        model: data.model ?? model, prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0,
        reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0, audio: u.prompt_tokens_details?.audio_tokens ?? 0,
        cost: fee === null || upstream === null ? null : dollars(fee + upstream),
        ref: typeof data.id === "string" ? data.id : undefined, tries: attempt + 1,
      };
      // answered, but nobody said what it cost: unknown, never free
      if (usage.cost === null && (u.is_byok || usage.prompt + usage.completion === 0)) usage.unknown = true;
      const failed = data.error ?? data.choices?.[0]?.error;
      if (failed) {
        // an error inside an answer: the model may have run, and what is reported (if anything) is billed
        console.error("OpenRouter error", String(failed.message ?? "").slice(0, 300));
        throw new AiFailed("The AI service had a problem. Try again shortly.", "ai_busy", usage);
      }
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
  const model = modelOf(opts);
  const body = {
    ...(opts.system && { systemInstruction: { parts: [{ text: opts.system }] } }),
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json", responseSchema: toGoogleSchema(schema), temperature: opts.temperature ?? 0.4,
      maxOutputTokens: opts.maxOutput + (opts.reasoningBudget ?? 1024),
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post(`${base}/v1beta/models/${model}:generateContent`, { "x-goog-api-key": geminiKey(opts.feature)! }, body);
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
        cost: null, ...(u.promptTokenCount === undefined && { unknown: true }),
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
  const p = providerFor(opts.feature);
  if (!p) throw new AiUnavailable("AI is not configured yet. Add an AI key in the hosting settings.", "ai_unconfigured");
  return p === "openrouter" ? viaOpenRouter<T>(parts, schema, opts) : viaGoogle<T>(parts, schema, opts);
}
