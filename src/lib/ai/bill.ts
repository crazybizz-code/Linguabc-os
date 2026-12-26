import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { openRouterKeys } from "./features";

/**
 * OpenRouter's own figure for our keys, added up: what they have cost this
 * month (UTC) and their spending limits (null: a key has none). A free, read-only request. Stored
 * beside our records (record_ai_bill, 0082), which raise an alert when the
 * two differ. Fish Audio has no such request here: compare its usage page by hand.
 */
export async function readOpenRouterBill(): Promise<"ok" | "not_used" | "failed"> {
  const keys = openRouterKeys();
  if (!keys.length) return "not_used";
  const admin = createAdminClient();
  if (!admin) return "failed";
  try {
    const base = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai";
    let month = 0, limit: number | null = 0;
    for (const key of keys) {
      const res = await fetch(`${base}/api/v1/key`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
      if (!res.ok) return "failed";
      const { data } = (await res.json()) as { data?: { usage_monthly?: unknown; limit?: unknown } };
      if (typeof data?.usage_monthly !== "number" || !(data.usage_monthly >= 0)) return "failed";   // a part of the bill is not the bill
      month += data.usage_monthly;
      limit = limit === null || typeof data.limit !== "number" ? null : limit + data.limit;
    }
    await reconcile(admin, base, keys);
    const { error } = await admin.rpc("record_ai_bill", { p_provider: "openrouter", p_month_usd: month, p_limit_usd: limit });
    return error ? "failed" : "ok";
  } catch { return "failed"; }
}

/**
 * Calls whose cost nobody told us, but whose answer had an id: OpenRouter can
 * say later what it charged (ai_unknown_costs, reconcile_ai_cost, 0090).
 * Until it does, and for calls that never got an id (a timeout), the
 * reservation stays counted. A read that fails changes nothing.
 */
async function reconcile(admin: NonNullable<ReturnType<typeof createAdminClient>>, base: string, keys: string[]) {
  const { data: rows } = await admin.rpc("ai_unknown_costs", { p_limit: 20 });
  for (const { id, ref } of rows ?? []) {
    for (const key of keys) {   // only the key that made the call may be allowed to read it
      const res = await fetch(`${base}/api/v1/generation?id=${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
      if (!res?.ok) continue;
      const { data } = (await res.json().catch(() => ({}))) as { data?: { total_cost?: unknown; is_byok?: unknown; upstream_inference_cost?: unknown } };
      const fee = data?.total_cost, upstream = data?.is_byok ? data.upstream_inference_cost : 0;
      // both must be real figures: a missing one is not zero
      if (typeof fee === "number" && fee >= 0 && typeof upstream === "number" && upstream >= 0) {
        await admin.rpc("reconcile_ai_cost", { p_id: id, p_cost_usd: Math.ceil((fee + upstream) * 1e6 - 1e-6) / 1e6 });
      }
      break;
    }
  }
}
