"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";
import type { ActionState } from "../../actions";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
/** Empty means "use the default"; otherwise a whole number in range. */
function intOrNull(v: string, max: number): number | null | "bad" {
  if (v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : "bad";
}
function moneyOrNull(v: string): number | null | "bad" {
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : "bad";
}
const friendly = (m: string) => (/forbidden|permission/i.test(m) ? "You don't have permission to do that." : "Could not save. Please try again.");

/** Jamy admin: one centre's AI limits, budget and the auto-release go-ahead (set_center_ai_limits). */
export async function saveCenterAiLimits(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = str(form.get("center_id"));
  if (!/^[0-9a-f-]{36}$/i.test(center)) return { error: "Could not save. Please try again." };
  const perDay = intOrNull(str(form.get("per_day")), 100_000);
  const perMonth = intOrNull(str(form.get("per_month")), 3_000_000);
  const budget = moneyOrNull(str(form.get("budget_usd")));
  if (perDay === "bad" || perMonth === "bad") return { error: "Limits are whole numbers, or empty for the default." };
  if (budget === "bad") return { error: "The budget is an amount in US dollars, or empty for the default." };
  const plan = str(form.get("plan_code")).slice(0, 40);
  const { error } = await supabase.rpc("set_center_ai_limits", {
    p_center: center, p_plan: plan, p_per_day: perDay, p_per_month: perMonth, p_budget_usd: budget,
    p_no_budget_cap: form.get("no_budget_cap") === "on", p_auto_release_allowed: form.get("auto_release_allowed") === "on",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/ai");
  return { ok: true };
}

/** Jamy admin: a model's price per million tokens from a date (set_ai_model_price). Empty: unknown, never zero. */
export async function saveModelPrice(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const model = str(form.get("model"));
  if (!/^[\w.:/-]{2,100}$/.test(model)) return { error: "Enter the model name as the provider writes it." };
  const nums = ["input", "output", "reasoning", "audio"].map((k) => {
    const v = str(form.get(k));
    if (v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 10_000 ? n : NaN;
  });
  if (nums.some((n) => Number.isNaN(n))) return { error: "Prices are US dollars per million tokens." };
  if (nums[0] == null || nums[1] == null) return { error: "Input and output prices are needed." };
  const from = str(form.get("effective_from"));
  const { error } = await supabase.rpc("set_ai_model_price", {
    p_model: model, p_effective_from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null,
    p_input: nums[0], p_output: nums[1], p_reasoning: nums[2], p_audio: nums[3], p_source: str(form.get("source")).slice(0, 200) || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/admin/ai");
  return { ok: true };
}
