import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * OpenRouter's own figure for this key: what it has cost this month (UTC)
 * and its spending limit (null: none). A free, read-only request. Stored
 * beside our records (record_ai_bill, 0082), which raise an alert when the
 * two differ. Fish Audio has no such request here: compare its usage page by hand.
 */
export async function readOpenRouterBill(): Promise<"ok" | "not_used" | "failed"> {
  if (!process.env.OPENROUTER_API_KEY) return "not_used";
  const admin = createAdminClient();
  if (!admin) return "failed";
  try {
    const base = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai";
    const res = await fetch(`${base}/api/v1/key`, { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!res.ok) return "failed";
    const { data } = (await res.json()) as { data?: { usage_monthly?: unknown; limit?: unknown } };
    const month = data?.usage_monthly;
    if (typeof month !== "number" || !(month >= 0)) return "failed";
    const { error } = await admin.rpc("record_ai_bill", { p_provider: "openrouter", p_month_usd: month, p_limit_usd: typeof data?.limit === "number" ? data.limit : null });
    return error ? "failed" : "ok";
  } catch { return "failed"; }
}
