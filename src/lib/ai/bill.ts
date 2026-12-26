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
    const { error } = await admin.rpc("record_ai_bill", { p_provider: "openrouter", p_month_usd: month, p_limit_usd: limit });
    return error ? "failed" : "ok";
  } catch { return "failed"; }
}
