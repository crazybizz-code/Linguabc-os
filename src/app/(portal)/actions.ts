"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { headStart } from "@/lib/assessment/worker";
import { getPortalContext } from "@/lib/portal/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUSY } from "@/lib/auth/busy";
import { TRIES } from "@/lib/auth/guard";
import { isPasswordOf } from "@/lib/auth/recovery";
import { telegramReadiness } from "@/lib/telegram/server";
import type { Answers } from "@/lib/questions";
import { statusFingerprint } from "@/components/assessment/fingerprint";

/** Parents choose their interface language (default Uzbek). */
export async function setParentLocale(locale: string) {
  if (!["uz", "ru", "en"].includes(locale)) return;
  const { supabase, userId } = await getPortalContext("parent");
  await supabase.from("profiles").update({ locale }).eq("id", userId);
  revalidatePath("/parent", "layout");
}

/**
 * A signed-in student who has no email chooses the Telegram that gets the link
 * when they forget their password (0097). It takes their password: a phone
 * left open is not enough. The database makes the link and checks the login.
 */
export async function connectRecovery(_: { error?: string; link?: string } | undefined, form: FormData): Promise<{ error?: string; link?: string }> {
  const { supabase, userId } = await getPortalContext("student");
  const [{ data }, bot] = await Promise.all([supabase.auth.getUser(), telegramReadiness()]);
  const admin = createAdminClient();
  if (!admin || !bot.ready || !data.user?.email) return { error: "This isn't available right now. Try again later." };
  const right = await isPasswordOf(data.user.email, String(form.get("password") ?? ""));
  if (right === "busy") return { error: BUSY };
  if (right === "tries") return { error: TRIES };
  if (!right) return { error: "The current password is wrong." };
  const { data: token, error } = await admin.rpc("start_recovery_connect", { p_user: userId });
  if (error || !token) return { error: "This isn't available right now. Try again later." };
  return { link: `https://t.me/${bot.username}?start=${token}` };
}

/** Students save progress or submit their homework answers ({question id: option index}). */
export async function saveHomework(homeworkId: string, answers: Answers, submit: boolean, revision?: number, quiet = false) {
  const index = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 20;
  const clean = Object.fromEntries(
    Object.entries(answers).filter(([k, v]) => /^[\w-]{1,40}$/.test(k)
      && (index(v) || (typeof v === "string" && v.length <= 20000) || (Array.isArray(v) && v.length <= 10 && v.every(index)))),
  );
  const { supabase } = await getPortalContext("student");
  const { error } = await supabase.rpc("save_submission", { p_homework: homeworkId, p_answers: clean, p_submit: submit, p_revision: typeof revision === "number" ? revision : undefined });
  const plain = /^(This homework was withdrawn|The questions were changed|Nothing is corrected yet)\b.*/.exec(error?.message ?? "");
  if (plain) return { error: plain[0] };
  if (error) return { error: /already submitted/i.test(error.message) ? "This homework was already submitted." : /too long/i.test(error.message) ? "Your answers are too long."
    : /recording is missing/i.test(error.message) ? "A recording is missing. Record your answer again." : "Could not save. Please try again." };
  if (!quiet) revalidatePath("/student", "layout");   // an automatic save must not redraw the page under the student
  // A head start for the queued AI assessment. The dispatcher (pg_cron) is
  // what guarantees it runs; this only saves up to a minute.
  if (submit) after(() => headStart({ jobBudgetMs: 60_000 }));
  return { ok: true };
}

/**
 * Where a submitted homework stands, as a short fingerprint (status, score,
 * AI state) the result page compares to decide whether to reload. Reads
 * through my_homework_result, so a student only ever learns about their own
 * work and never sees an unreleased AI result.
 */
export async function homeworkStatus(homeworkId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(homeworkId)) return null;
  const { supabase } = await getPortalContext("student");
  const { data } = await supabase.rpc("my_homework_result", { p_homework: homeworkId });
  const r = data as { status?: string; score?: number | null; assessment_state?: string } | null;
  return r ? statusFingerprint(r) : null;
}

/** Marks a practice attempt in the database; returns which answers were right, never the key. */
export async function checkPractice(itemId: string, answers: Answers): Promise<{ result?: { score: number | null; earned: number; total: number; correct: Record<string, boolean> }; error?: string }> {
  const { supabase } = await getPortalContext("student");
  const { data, error } = await supabase.rpc("practice_library_item", { p_item: String(itemId), p_answers: answers ?? {} });
  if (error || !data) {
    const m = error?.message ?? "";
    return { error: /3 times today/.test(m) ? "You have practised this 3 times today. Try another one." : /homework/.test(m) ? "Your centre set this as homework, so it is not open for practice." : "Something went wrong. Try again." };
  }
  const r = data as { score: number | null; earned: number; total: number; correct: Record<string, boolean> };
  return { result: { score: r.score == null ? null : Number(r.score), earned: r.earned, total: r.total, correct: r.correct ?? {} } };
}


/** The student asks for a prize; the coins are held until staff hand it over or say no. */
export async function requestPrize(itemId: string): Promise<{ ok?: boolean; error?: string; vars?: Record<string, string> }> {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return { error: "Could not save. Please try again." };
  const { supabase } = await getPortalContext("student");
  const { error } = await supabase.rpc("request_prize", { p_item: itemId });
  if (error) {
    const m = error.message.match(/not enough coins: (\d+) of (\d+)/i);
    if (m) return { error: "Not enough coins: you have {have}, this costs {cost}.", vars: { have: m[1], cost: m[2] } };
    if (/out of stock/i.test(error.message)) return { error: "This prize is out of stock." };
    const cap = error.message.match(/capped at (\d+) percent/i);
    if (cap) return { error: "You can take at most {n}% off your fee in coin prizes each month.", vars: { n: cap[1] } };
    if (/not available|switched off/i.test(error.message)) return { error: "This prize is not available." };
    return { error: "Could not save. Please try again." };
  }
  revalidatePath("/student/coins");
  return { ok: true };
}
