"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";
import type { ActionState } from "@/app/(staff)/actions";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const uuid = (v: FormDataEntryValue | null) => (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(str(v)) ? str(v) : null);
const day = (v: FormDataEntryValue | null) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : null);
/** Whole numbers only; spaces and commas between thousands are fine, "1500.50" is not. */
const whole = (v: FormDataEntryValue | null) => {
  const s = str(v).replace(/[\s,](?=\d{3}(\D|$))/g, "");
  return /^\d{1,12}$/.test(s) ? Number(s) : null;
};

/** The database's own sentences carry the hint "subscription" (0087); anything else gets a plain one. */
function done(error: { message: string; hint?: string | null } | null): ActionState {
  if (error) {
    if (error.hint === "subscription") return { error: error.message };
    return { error: /forbidden|permission|not a demo/i.test(error.message) ? "You don't have permission to do that." : "Could not save. Please try again." };
  }
  revalidatePath("/platform", "layout");
  return { ok: true };
}

export async function savePlan(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const price = whole(form.get("monthly_price"));
  if (price === null) return { error: "Give the monthly price in whole UZS." };
  const limit = str(form.get("student_limit")) ? whole(form.get("student_limit")) : null;
  if (str(form.get("student_limit")) && !limit) return { error: "The student limit is a whole number above 0, or empty." };
  const { error } = await supabase.rpc("platform_save_plan", {
    p_code: str(form.get("code")), p_name: str(form.get("name")), p_monthly_price: price, p_student_limit: limit,
    p_ai_plan: str(form.get("ai_plan")), p_active: form.get("active") === "on",
  });
  return done(error);
}

/** The whole Library and its answers for a centre's academic staff, or 10 items (0098). */
export async function setLibraryAccess(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  if (!center) return { error: "Could not save. Please try again." };
  return done((await supabase.rpc("platform_set_library_access", { p_center: center, p_open: form.get("open") === "1" })).error);
}

export async function setSubscription(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  const end = day(form.get("period_end"));
  if (!center) return { error: "Could not save. Please try again." };
  if (!end) return { error: "Choose the last day: after the first day, at most five years ahead." };
  const { error } = await supabase.rpc("platform_set_subscription", {
    p_center: center, p_plan: str(form.get("plan_code")), p_trial: form.get("is_trial") === "on",
    p_period_start: day(form.get("period_start")), p_period_end: end, p_note: str(form.get("note")).slice(0, 500),
  });
  return done(error);
}

export async function removeSubscription(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  if (!center) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("platform_remove_subscription", { p_center: center });
  return done(error);
}

export async function recordSubscriptionPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  const amount = whole(form.get("amount"));
  const paidOn = day(form.get("paid_on"));
  if (!center) return { error: "Could not save. Please try again." };
  if (!amount) return { error: "Give the amount in whole UZS." };
  if (!paidOn) return { error: "Give the day the money came: not in the future." };
  const { error } = await supabase.rpc("platform_record_subscription_payment", {
    p_center: center, p_amount: amount, p_months: whole(form.get("months")) ?? 0, p_paid_on: paidOn, p_note: str(form.get("note")).slice(0, 500),
  });
  return done(error);
}

export async function correctSubscriptionPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const payment = uuid(form.get("payment_id"));
  if (!payment) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("platform_correct_subscription_payment", { p_payment: payment, p_reason: str(form.get("reason")) });
  return done(error);
}

export async function createDemo(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const { error } = await supabase.rpc("platform_create_demo", { p_name: str(form.get("name")) });
  return done(error);
}

export async function resetDemo(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  if (!center) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("platform_reset_demo", { p_center: center });
  return done(error);
}

export async function deleteDemo(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const center = uuid(form.get("center_id"));
  if (!center) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("platform_delete_demo", { p_center: center });
  return done(error);
}
