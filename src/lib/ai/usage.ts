import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { AiFailed, AiUnavailable, type Usage } from "./gemini";

/**
 * Records the outcome of one AI request claimed with claim_ai_once (./once.ts). Written by the server with the service role
 * (finish_ai_usage, migration 0078): users cannot report their own usage.
 * The cost is the provider's figure when it gave one; otherwise the
 * database computes it from the price list, or marks it unknown.
 */
export async function recordAiUsage(id: number, usage: Usage | null, ok: boolean): Promise<void> {
  const admin = createAdminClient();
  if (!admin) { console.error("AI usage not recorded: the server has no service key"); return; }
  const { error } = await admin.rpc("finish_ai_usage", {
    p_id: id, p_model: usage?.model ?? "", p_prompt: usage?.prompt ?? 0, p_completion: usage?.completion ?? 0,
    p_reasoning: usage?.reasoning ?? 0, p_audio: usage?.audio ?? 0, p_provider_cost: usage?.cost ?? null, p_ok: ok,
    p_charge_unknown: usage?.unknown ?? false,
  });
  if (usage?.unknown && usage.ref) await admin.rpc("note_ai_ref", { p_id: id, p_ref: usage.ref });   // so that bill.ts can read the real figure
  if (error) console.error("AI usage not recorded");   // fixed text: no request details in logs
}

const UNKNOWN: Usage = { model: "", prompt: 0, completion: 0, reasoning: 0, audio: 0, cost: null, unknown: true };

/**
 * What a failed request cost: the usage of an answer that was billed but
 * unusable; null (free) when the provider refused it; otherwise unknown,
 * and the database keeps the request's reservation. Never a guess of zero.
 */
export function usageOf(e: unknown): Usage | null {
  if (e instanceof AiFailed) return e.usage;
  if (e instanceof AiUnavailable && !e.chargeUnknown) return null;
  return { ...UNKNOWN, ref: e instanceof AiUnavailable ? e.ref : undefined };
}
