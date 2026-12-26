import "server-only";
import { getPlatformContext } from "@/lib/auth/platform";
import { recordAiUsage, usageOf } from "./usage";
import { AiUnavailable } from "./gemini";
import type { AiLimit } from "./assignment-draft";
import { publicDbError } from "@/lib/db-error";

const friendly = (m: string) => (/forbidden|permission/i.test(m) ? "You don't have permission to do that." : publicDbError(m));

function aiError(e: unknown) {
  if (e instanceof AiUnavailable) return e.message;
  console.error(e);
  return "Something went wrong. Try again.";
}

/**
 * Runs one AI or voice job for a Jamy admin, recorded as their usage (no
 * centre). `limit`, the most it can use, is reserved from Jamy's own monthly
 * budget first (claim_admin_ai_request, 0082).
 */
export async function withAdminAi<T>(kind: "test" | "audio", limit: AiLimit, run: () => Promise<{ value: T; model: string; prompt: number; completion: number; reasoning?: number; audio?: number; cost: number | null; unknown?: boolean }>): Promise<{ value?: T; error?: string }> {
  const { supabase } = await getPlatformContext();
  const { data: id, error } = await supabase.rpc("claim_admin_ai_request", {
    p_kind: kind, p_model: limit.model, p_max_input: limit.input, p_max_output: limit.output, p_cost_reported: limit.costReported,
  });
  if (error || id == null) return { error: error ? friendly(error.message) : "You don't have permission to do that." };
  try {
    const r = await run();
    await recordAiUsage(id, { model: r.model, prompt: r.prompt, completion: r.completion, reasoning: r.reasoning ?? 0, audio: r.audio ?? 0, cost: r.cost, unknown: r.unknown }, true);
    return { value: r.value };
  } catch (e) {
    await recordAiUsage(id, usageOf(e), false);
    return { error: aiError(e) };
  }
}
