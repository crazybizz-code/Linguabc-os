"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";
import { readOpenRouterBill } from "@/lib/ai/bill";
import type { ActionState } from "@/app/(staff)/actions";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
/** Empty means "from the plan"; otherwise a whole number in range. */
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
const friendly = (m: string) => (/forbidden|permission/i.test(m) ? "You don't have permission to do that."
  : /no AI plan/i.test(m) ? "There is no AI plan with that code."
  : /monthly budget, or|plan code|assessments a day|Say in a sentence|quality check|beta release|Write down how the centre|Choose kinds of work/i.test(m) ? m.replace(/^.*?ERROR:\s*/, "")
  : "Could not save. Please try again.");

const FEATURES = ["assessment", "generate", "extract", "audio", "test"];
const featuresOf = (form: FormData) => FEATURES.filter((f) => form.get(`feature_${f}`) === "on");
/** The plan's last day (Tashkent), as the moment it ends. Empty: no end. */
function endOf(v: string): string | null | "bad" {
  if (v === "") return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00+05:00`) : new Date(NaN);
  if (Number.isNaN(d.getTime())) return "bad";
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

/** Jamy admin: one centre's plan, features, end date, overrides and the auto-release go-ahead (save_center_ai_plan). */
export async function saveCenterAiLimits(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = str(form.get("center_id"));
  if (!/^[0-9a-f-]{36}$/i.test(center)) return { error: "Could not save. Please try again." };
  const perDay = intOrNull(str(form.get("per_day")), 100_000);
  const perMonth = intOrNull(str(form.get("per_month")), 3_000_000);
  const budget = moneyOrNull(str(form.get("budget_usd")));
  if (perDay === "bad" || perMonth === "bad") return { error: "Limits are whole numbers, or empty to use the plan." };
  if (budget === "bad") return { error: "The budget is an amount in US dollars, or empty to use the plan." };
  const plan = str(form.get("plan_code")).slice(0, 40);
  const until = endOf(str(form.get("valid_until")));
  if (until === "bad") return { error: "Choose the plan's last day, or leave it empty." };
  const { error } = await supabase.rpc("save_center_ai_plan", {
    p_center: center, p_plan: plan, p_per_day: perDay, p_per_month: perMonth, p_budget_usd: budget,
    p_no_budget_cap: form.get("no_budget_cap") === "on", p_auto_release_allowed: form.get("auto_release_allowed") === "on",
    p_features: form.get("own_features") === "on" ? featuresOf(form) : null, p_valid_until: until,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: create or edit an AI plan (save_ai_plan). A plan has a budget, or explicitly none. */
export async function saveAiPlan(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const code = str(form.get("code"));
  const name = str(form.get("name")).slice(0, 80);
  if (!/^[a-z0-9_-]{1,40}$/.test(code)) return { error: "A plan code is lower-case letters, digits, - or _." };
  if (!name) return { error: "Give the plan a name." };
  const perDay = intOrNull(str(form.get("per_day")), 100_000);
  const perMonth = intOrNull(str(form.get("per_month")), 3_000_000);
  if (perDay === "bad" || perMonth === "bad" || perDay === null || perMonth === null) return { error: "Give the assessments a day and a month as whole numbers." };
  const noCap = form.get("no_budget_cap") === "on";
  const budget = moneyOrNull(str(form.get("budget_usd")));
  if (budget === "bad" || (noCap ? budget !== null : budget === null)) return { error: "Give a monthly budget in US dollars, or tick no money cap (not both)." };
  const { error } = await supabase.rpc("save_ai_plan", {
    p_code: code, p_name: name, p_per_day: perDay, p_per_month: perMonth, p_budget_usd: budget, p_no_budget_cap: noCap, p_features: featuresOf(form),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: the default plan and the per-question reservation for unpriced models (set_ai_limit_defaults). */
export async function saveAiDefaults(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const reserve = Number(str(form.get("reserve")));
  if (!Number.isFinite(reserve) || reserve <= 0 || reserve > 10) return { error: "The reserve is an amount in US dollars above 0 and up to 10." };
  const num = (k: string) => { const v = str(form.get(k)); return v === "" ? null : Number(v); };
  const attempts = num("max_attempts"), written = num("written_minutes"), spoken = num("spoken_minutes");
  if (attempts == null || written == null || spoken == null) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("set_ai_limit_defaults", {
    p_default_plan: str(form.get("default_plan")) || null, p_reserve_usd_per_item: reserve, p_max_attempts: attempts,
    p_audio_days: num("audio_days"), p_text_days: num("text_days"), p_written_minutes: written, p_spoken_minutes: spoken,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: the monthly budget for Jamy's own AI (set_platform_ai_budget). There is always one. */
export async function savePlatformBudget(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const budget = moneyOrNull(str(form.get("budget_usd")));
  if (budget === "bad" || budget === null || budget > 100_000) return { error: "Give a monthly budget in US dollars. 0 stops Jamy's own AI." };
  const { error } = await supabase.rpc("set_platform_ai_budget", { p_budget_usd: budget });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: the limit over all AI spending together (set_ai_total). */
export async function saveTotal(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const cap = moneyOrNull(str(form.get("cap_usd")));
  if (cap === "bad" || cap === null || cap > 1_000_000) return { error: "Give the limit in US dollars, and say whether it is for each month or in all." };
  const { error } = await supabase.rpc("set_ai_total", { p_cap_usd: cap, p_period: str(form.get("period")), p_library_on: form.get("library_on") === "on" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: AI marks for speaking (set_speaking_ai) or AI follow-up questions (set_ai_followups), on or off, with the reason. */
export async function saveSpeakingSwitch(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const which = str(form.get("which")), args = { p_on: form.get("on") === "true", p_reason: str(form.get("reason")) };
  if (which !== "marks" && which !== "followups") return { error: "Something went wrong. Try again." };
  const { error } = which === "marks" ? await supabase.rpc("set_speaking_ai", args) : await supabase.rpc("set_ai_followups", args);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: the supervised beta (0103): accept a passed quality check, switch a release on or off, or set what a centre is in it for. */
export async function acceptCheck(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const { error } = await supabase.rpc("accept_ai_quality_check", { p_id: Number(str(form.get("id"))), p_note: str(form.get("note")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}
export async function saveBetaRelease(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const { error } = await supabase.rpc("set_ai_beta", { p_version: str(form.get("version")), p_on: form.get("on") === "true", p_reason: str(form.get("reason")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}
export async function saveBetaCenter(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = str(form.get("center_id")), on = str(form.get("privacy_on"));
  if (!/^[0-9a-f-]{36}$/i.test(center)) return { error: "Could not save. Please try again." };
  const scopes = ["ielts_writing", "ielts_speaking", "level_writing", "level_speaking"].filter((s) => form.get(s) === "on");
  const { error } = await supabase.rpc("set_ai_beta_center", { p_center: center, p_scopes: scopes, p_privacy_on: /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : null, p_privacy_note: str(form.get("privacy_note")) || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: paid AI work done outside the app, so that the limit counts it (add_ai_other_spend). */
export async function addOtherSpend(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const usd = Number(str(form.get("usd")));
  if (!Number.isFinite(usd) || usd === 0) return { error: "Give an amount in US dollars and what it was for." };
  const { error } = await supabase.rpc("add_ai_other_spend", { p_usd: usd, p_note: str(form.get("note")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/ai");
  return { ok: true };
}

/** Jamy admin: read OpenRouter's monthly figure now (it is also read once a day). */
export async function checkBill(): Promise<void> {
  await getPlatformContext();
  await readOpenRouterBill();
  revalidatePath("/platform/ai");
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
  revalidatePath("/platform/ai");
  return { ok: true };
}
