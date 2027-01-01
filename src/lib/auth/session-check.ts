/**
 * Tells "this session has ended" from "the sign-in service didn't answer".
 * Only the first may send somebody to the login page. Too many renewals at
 * one moment (429, a class that opens the app together) is not an answer either. Used by src/proxy.ts;
 * grants nothing: without an answer no page is shown.
 */
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { isBusy } from "./busy.ts";

/** supabase-js repeats a failed refresh for up to 30 seconds; nobody waits that long for a first page. */
export const WAIT_MS = 10_000;

const TIMED_OUT = "session_check_timed_out";
type Answer<D> = { data: D | null; error: unknown };

export async function answered<D>(check: Promise<Answer<D>>, wait = WAIT_MS): Promise<Answer<D>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Answer<D>>((resolve) => { timer = setTimeout(() => resolve({ data: null, error: { code: TIMED_OUT } }), wait); });
  try {
    return await Promise.race([check, late]);
  } finally {
    clearTimeout(timer);
  }
}

export const unreachable = (error: unknown): boolean =>
  isAuthRetryableFetchError(error) || isBusy(error) || (error as { code?: string } | null)?.code === TIMED_OUT;

/** Stands alone (no scripts, no app files) and loads the same address again after 4 to 8 seconds: not everybody at once. */
export function unreachablePage(): Response {
  return new Response(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="${4 + Math.floor(Math.random() * 5)}"><title>Jamy</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F5ECE8;color:#17211D;font:15px/1.6 system-ui,sans-serif;text-align:center"><main style="padding:24px">
<h1 style="font-size:20px;margin:0 0 12px">Jamy</h1>
<p>Aloqa yo‘q. Sahifa o‘zi qayta ochiladi.</p><p>Нет связи. Страница откроется сама.</p><p>No connection. This page will open by itself.</p>
</main></body></html>`, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "retry-after": "5" } });
}
