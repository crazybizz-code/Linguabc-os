/**
 * Where to send someone after sign-in or an email link: a path on this site,
 * never another site. Browsers read "/\evil.com" as "//evil.com", and tabs or
 * newlines are dropped from URLs, so a plain startsWith("/") check is not
 * enough: the path is parsed and must stay on the same origin.
 */
const BASE = "https://jamy.invalid";

export function safeNext(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  let url: URL;
  try { url = new URL(value, BASE); } catch { return fallback; }
  if (url.origin !== BASE) return fallback;
  return url.pathname + url.search + url.hash;
}
