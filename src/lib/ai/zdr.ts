/**
 * Which hosts of a route keep nothing at all, by OpenRouter's public list
 * (one free GET, no key, nothing about the request is sent). Strict means on
 * the zero-retention list AND not under "Safety Retention", which may keep
 * flagged prompts.
 *
 * Fails closed: a list that cannot be read, a host that left it, a price
 * above the route's, or a parameter the host no longer takes all mean "no
 * host", and the caller sends nothing. There is no other model to fall back to.
 * This is on top of zdr: true in every request and of the account's own
 * settings (AI_STUDENT_PRIVACY), not instead of them.
 */
import { sentParameters, type Route } from "./routes.ts";

type Endpoint = { model_id?: unknown; tag?: unknown; safety_retention?: unknown; supported_parameters?: unknown; pricing?: { prompt?: unknown; completion?: unknown } };
const KEEP_MS = 60 * 60_000, RETRY_MS = 60_000;
let list: { from: string; at: number; rows: Promise<Endpoint[] | null> } | undefined;
export const forgetZdrList = () => { list = undefined; };

async function read(base: string): Promise<Endpoint[] | null> {
  try {
    const r = await fetch(`${base}/api/v1/endpoints/zdr`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    const { data } = (await r.json()) as { data?: unknown };
    if (!Array.isArray(data)) throw new Error("not a list");
    return data as Endpoint[];
  } catch (e) {
    console.error("The list of zero-retention hosts could not be read", e instanceof Error ? e.message : "");
    return null;
  }
}

const within = (price: unknown, max: number) => { const n = typeof price === "string" || typeof price === "number" ? Number(price) * 1e6 : NaN; return Number.isFinite(n) && n >= 0 && n <= max * 1.000001; };

/** Pure: the hosts of `rows` this route may use for personal work. */
export function strictHostsIn(rows: readonly Endpoint[], r: Route): string[] {
  const need = sentParameters(r);
  return [...new Set(rows.filter((e) => e.model_id === r.model && e.safety_retention === false && typeof e.tag === "string"
    && (r.hosts === null || r.hosts.includes(e.tag))
    && within(e.pricing?.prompt, r.maxPrice.prompt) && within(e.pricing?.completion, r.maxPrice.completion)
    && Array.isArray(e.supported_parameters) && need.every((p) => (e.supported_parameters as unknown[]).includes(p)))
    .map((e) => e.tag as string))];
}

export async function strictHosts(r: Route, base = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai"): Promise<string[]> {
  if (!list || list.from !== base || Date.now() - list.at > KEEP_MS) {
    const mine = { from: base, at: Date.now(), rows: read(base) };
    list = mine;
    // a failed read is asked again after a minute, not after an hour
    void mine.rows.then((x) => { if (!x) mine.at = Date.now() - KEEP_MS + RETRY_MS; });
  }
  const rows = await list.rows;
  return rows ? strictHostsIn(rows, r) : [];
}
