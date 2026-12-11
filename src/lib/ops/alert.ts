// Ops alerts to Telegram. Pure (no "@/" or "server-only") so tests load it.
//
// Privacy: an alert carries the route file, the kind of request, the error's
// digest and the time. Never the error message, the URL, query strings,
// headers or a body: those can carry a student's name, a phone number or a
// token. The digest is enough to find the full error in Vercel's logs.

export type ErrorInfo = { routePath?: string; routeType?: string; digest?: string; method?: string };

const lastSent = new Map<string, number>();
export const QUIET_MS = 10 * 60_000;

/** One alert per route file per 10 minutes on this server instance. */
export function shouldAlert(key: string, now = Date.now()): boolean {
  const prev = lastSent.get(key);
  if (prev !== undefined && now - prev < QUIET_MS) return false;
  lastSent.set(key, now);
  if (lastSent.size > 500) lastSent.clear();
  return true;
}

const clean = (v: unknown, max = 120) => String(v ?? "").replace(/[<>&]/g, "").slice(0, max);

export function errorAlertText(e: ErrorInfo, at: Date, tz = "Asia/Tashkent"): string {
  const when = at.toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return [
    "⚠️ Jamy: server error",
    `Page: ${clean(e.routePath) || "unknown"}`,
    `Kind: ${clean(e.routeType) || "unknown"}${e.method ? ` (${clean(e.method, 10)})` : ""}`,
    e.digest ? `Digest: ${clean(e.digest, 40)} (search it in Vercel logs)` : "",
    `Time: ${when} Tashkent`,
  ].filter(Boolean).join("\n");
}

/** Sends one alert; never throws (an alert must not break the request). */
export async function sendAlert(token: string | undefined, chat: string | undefined, text: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!token || !chat || !/^-?\d{5,20}$/.test(chat)) return false;
  try {
    const r = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
