import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { AiFailed, type Usage } from "./gemini";

/**
 * Records the outcome of one AI request claimed with claim_ai_request or
 * claim_admin_ai_request. Written by the server with the service role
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
  });
  if (error) console.error("AI usage not recorded");   // fixed text: no request details in logs
}

/** The usage of a failed call the provider still billed (an unusable answer), else null. */
export const usageOf = (e: unknown): Usage | null => (e instanceof AiFailed ? e.usage : null);
