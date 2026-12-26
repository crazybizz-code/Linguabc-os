import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import type { AiLimit } from "./assignment-draft";
import { usageOf, recordAiUsage } from "./usage";
import { AiUnavailable, type Usage } from "./gemini";
import { publicDbError } from "@/lib/db-error";

/** What is asked for, as one number: the same words, options and file give the same one. */
export const fingerprint = (what: unknown[]) => {
  const h = createHash("sha256");
  for (const w of what) { const b = w instanceof Uint8Array ? w : Buffer.from(JSON.stringify(w ?? null)); h.update(`${b.byteLength}:`).update(b); }
  return h.digest("hex");
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RUNNING = "This is already being made. Wait a minute, then try again: you will get the same one.";

export type OnceRequest = {
  center: string | null;      // null: the Jamy library
  kind: "generate" | "extract" | "audio" | "test";
  what: unknown[];            // everything that decides the answer
  attempt?: unknown;          // one press of the button in the browser (src/components/ai/use-once.ts)
  fresh?: boolean;            // the person asked for another one: only then is an answer made again
  limit: AiLimit;
};

/**
 * The only way to a paid drafting or voice call. The database checks the
 * role, plan, limits and budgets, reserves the most the call can cost, and
 * refuses a second copy of a request that is still being made (claim_ai_once,
 * 0090). What was already made in the last day is given again from what was
 * stored, free (`replayed`), also after a reload; `fresh` asks for another
 * one. Without that function nothing is sent.
 */
export async function runOnce<T>(supabase: Awaited<ReturnType<typeof createClient>>, q: OnceRequest, run: () => Promise<{ value: T; usage: Usage }>): Promise<{ value?: T; replayed?: boolean; error?: string }> {
  const attempt = typeof q.attempt === "string" && UUID.test(q.attempt) ? q.attempt : crypto.randomUUID();
  const { data, error } = await supabase.rpc("claim_ai_once", {
    p_center: q.center, p_kind: q.kind, p_fingerprint: fingerprint([q.kind, ...q.what]), p_attempt: attempt,
    p_model: q.limit.model, p_max_input: q.limit.input, p_max_output: q.limit.output, p_cost_reported: q.limit.costReported, p_fresh: q.fresh === true,
  });
  const c = data as { state?: string; id?: number; result?: unknown } | null;
  if (!error && c?.state === "done") return { value: c.result as T, replayed: true };
  if (!error && c?.state === "running") return { error: RUNNING };
  if (error || c?.state !== "run" || typeof c.id !== "number") {
    // our own refusals say why; anything else (a lost connection) is not for people to read
    const said = error && !/forbidden|permission/i.test(error.message) && (q.center === null || error.hint === "ai_plan");
    return { error: said ? publicDbError(error.message) : "You don't have permission to do that." };
  }
  // The answer is stored before its cost: in between, a repeat already finds it.
  try {
    const { value, usage } = await run();
    await finish(c.id, value);
    await recordAiUsage(c.id, usage, true);
    return { value };
  } catch (e) {
    await finish(c.id, null);
    await recordAiUsage(c.id, usageOf(e), false);
    if (e instanceof AiUnavailable) return { error: e.message };
    console.error(e);
    return { error: "Something went wrong. Try again." };
  }
}

async function finish(id: number, result: unknown) {
  const { error } = (await createAdminClient()?.rpc("finish_ai_once", { p_id: id, p_result: (result ?? null) as never })) ?? { error: true };
  if (error) console.error("AI answer not stored");   // fixed text: no request details in logs
}
