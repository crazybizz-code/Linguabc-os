/**
 * Every model our requests may name, and how it has to be asked. Pure.
 *
 * A route pins the hosts that may run the model: OpenRouter never chooses
 * another one. The list below says which hosts we looked at; whether they
 * still keep nothing is read from OpenRouter's public list before each
 * request with personal work (./zdr.ts), and without one of them nothing is
 * sent. Being here does NOT make a model a marker: marking models belong to
 * an engine release (src/lib/assessment/release.ts), and the ones that are
 * only being compared are in src/lib/assessment/candidates.ts.
 */
export type Takes = "text" | "image" | "file" | "audio";
export type Route = {
  readonly model: string;
  /** Hosts (OpenRouter's tags) that may run it; null: any host on the strict list. */
  readonly hosts: readonly string[] | null;
  readonly takes: readonly Takes[];
  /** Recording formats the route is believed to accept. Checked with a real, paid request before use. */
  readonly audio?: readonly string[];
  /** Hosts refuse parameters they do not list (require_parameters), so only listed ones are sent. */
  readonly temperature: boolean;
  readonly cap: "max_tokens" | "max_completion_tokens";
  /** budget: a number of tokens; effort: a level; null: the model does not reason. */
  readonly reasoning: "budget" | "effort" | null;
  /** The highest price accepted, US dollars per million tokens. The database's price list has the same figures (0091). */
  readonly maxPrice: { readonly prompt: number; readonly completion: number };
};

const route = (r: Route): Route => Object.freeze(r);
const text = ["text"] as const;

/** Checked on 26 December 2026 with scripts/zdr-check.mjs. */
export const ROUTES: Readonly<Record<string, Route>> = Object.freeze(Object.fromEntries([
  // the model of release assess-2026-12.2, asked exactly as that release always did. No host keeps nothing
  // today, so it is refused; if one appears it is used again, under the same release.
  route({ model: "google/gemini-3.7-flash", hosts: null, takes: ["text", "image", "file", "audio"], audio: ["audio/webm", "audio/ogg", "audio/mp4"], temperature: true, cap: "max_tokens", reasoning: "budget", maxPrice: { prompt: 2, completion: 7 } }),
  route({ model: "openai/gpt-6.1-sol", hosts: ["azure"], takes: [...text, "image", "file"], temperature: false, cap: "max_completion_tokens", reasoning: "effort", maxPrice: { prompt: 2, completion: 10 } }),
  route({ model: "openai/gpt-6.1-terra", hosts: ["azure"], takes: [...text, "image", "file"], temperature: false, cap: "max_completion_tokens", reasoning: "effort", maxPrice: { prompt: 1, completion: 5 } }),
  route({ model: "anthropic/claude-sonnet-5.6", hosts: ["google-vertex/global"], takes: [...text, "image", "file"], temperature: false, cap: "max_tokens", reasoning: "budget", maxPrice: { prompt: 2, completion: 10 } }),
  route({ model: "anthropic/claude-opus-5.5", hosts: ["google-vertex/global"], takes: [...text, "image", "file"], temperature: false, cap: "max_tokens", reasoning: "budget", maxPrice: { prompt: 4, completion: 20 } }),
  route({ model: "mistralai/mistral-large-4-0", hosts: ["mistral/zdr"], takes: [...text, "image"], temperature: true, cap: "max_tokens", reasoning: "budget", maxPrice: { prompt: 0.7, completion: 2.1 } }),
  route({ model: "mistralai/voxtral-small-24b-2507", hosts: ["mistral/zdr"], takes: [...text, "audio"], audio: ["audio/wav", "audio/mpeg"], temperature: true, cap: "max_tokens", reasoning: null, maxPrice: { prompt: 0.1, completion: 0.3 } }),
  route({ model: "meta/muse-spark-open", hosts: ["modal", "together", "fireworks"], takes: [...text, "image", "audio"], audio: ["audio/wav", "audio/mpeg"], temperature: true, cap: "max_tokens", reasoning: "effort", maxPrice: { prompt: 1.25, completion: 4.25 } }),
  // never the maker's own service: only these two hosts
  route({ model: "xiaomi/mimo-v2.6-pro", hosts: ["deepinfra/fp8", "inworld/us"], takes: [...text, "image", "audio"], audio: ["audio/wav", "audio/mpeg"], temperature: true, cap: "max_tokens", reasoning: "budget", maxPrice: { prompt: 0.4, completion: 0.8 } }),
].map((r) => [r.model, r])));

export const routeOf = (model: string): Route | null => (Object.hasOwn(ROUTES, model) ? ROUTES[model] : null);

/** The parameters a request on this route sends, as OpenRouter's list names them. */
export const sentParameters = (r: Route): string[] =>
  ["structured_outputs", r.cap, ...(r.temperature ? ["temperature"] : []), ...(r.reasoning ? ["reasoning"] : [])];
