import "server-only";
import { getPlatformContext } from "@/lib/auth/platform";
import { runOnce } from "./once";
import type { AiLimit } from "./assignment-draft";

/**
 * Runs one AI or voice job for a Jamy admin, recorded as their usage (no
 * centre). `limit`, the most it can use, is reserved from Jamy's own monthly
 * budget first (claim_admin_ai_request, 0082). `what` is everything that
 * decides the answer: a second copy is refused while the first is being made.
 */
export async function withAdminAi<T>(kind: "test" | "audio", what: unknown[], limit: AiLimit, run: () => Promise<{ value: T; model: string; prompt: number; completion: number; reasoning?: number; audio?: number; cost: number | null; unknown?: boolean; ref?: string }>): Promise<{ value?: T; error?: string }> {
  const { supabase } = await getPlatformContext();
  return runOnce<T>(supabase, { center: null, kind, what, limit }, async () => {
    const { value, reasoning = 0, audio = 0, ...usage } = await run();
    return { value, usage: { ...usage, reasoning, audio } };
  });
}
