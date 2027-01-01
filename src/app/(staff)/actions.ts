"use server";

import { BUSY, isBusy, isWeak, LATER, patiently, WEAK } from "@/lib/auth/busy";
import { guarded, TRIES } from "@/lib/auth/guard";
import type { Json } from "@/lib/supabase/database.types";
import { parseDiscount, parseDueDay, parseFee } from "@/lib/fees";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { kickTelegramDispatch, telegramReadiness } from "@/lib/telegram/server";
import { recoveryReady, sendRecoveryLink } from "@/lib/auth/recovery";
import { z } from "zod";
import { getStaffContext, ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { siteUrl } from "@/lib/supabase/config";
import { publicDbError } from "@/lib/db-error";
import { dueAt, homeworkError } from "@/lib/homework/due";
import { EXPENSE_CATEGORIES } from "./finance/categories";

export type ActionState = { error?: string; errorVars?: Record<string, string | number>; ok?: boolean; link?: string; id?: string; count?: number; made?: { login: string; password: string } } | undefined;

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const optional = (v: FormDataEntryValue | null) => str(v) || null;
const money = (v: FormDataEntryValue | null) => {
  // Whole UZS only: "150000.50" or "1 500 000,00" must not become 15,000,050.
  if (/[.,]\d{1,2}\s*$/.test(str(v))) return null;
  const digits = str(v).replace(/[^\d]/g, "");
  return digits ? Number(digits) : null;
};

/** Turn database errors into something a centre admin can act on. */
function friendly(message: string): string {
  if (/forbidden|row-level security|permission/i.test(message)) return "You don't have permission to do that.";
  if (/schedule conflict/i.test(message)) return message.replace(/^.*schedule conflict/i, "Schedule conflict");
  if (/duplicate key.*(name|code)/i.test(message)) return "That name is already used in this centre.";
  if (/group is full/i.test(message)) return message.replace(/^.*group is full/i, "This group is full");
  return publicDbError(message);
}

// ------------------------------------------------------------------ branches
export async function addBranch(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const name = str(form.get("name"));
  if (name.length < 2) return { error: "Enter a branch name." };
  const { error } = await supabase.from("branches").insert({
    center_id: workspace.centerId,
    name,
    address: optional(form.get("address")),
    phone: optional(form.get("phone")),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}

// ------------------------------------------------------------------- courses
const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

export async function addCourse(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const name = str(form.get("name"));
  if (name.length < 2) return { error: "Enter a course name." };
  const level = str(form.get("level"));
  const weeks = Number(str(form.get("duration_weeks"))) || null;
  const code = (str(form.get("code")) || name).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
  const { error } = await supabase.from("courses").insert({
    center_id: workspace.centerId,
    name,
    code,
    level: (CEFR as readonly string[]).includes(level) ? (level as (typeof CEFR)[number]) : null,
    duration_weeks: weeks,
    default_monthly_fee: money(form.get("default_monthly_fee")) ?? 0,
    description: optional(form.get("description")),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}

// -------------------------------------------------------------------- groups
export async function createGroup(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const weekdays = form.getAll("weekday").map((d) => Number(d)).filter((d) => d >= 1 && d <= 7);
  const { data, error } = await supabase.rpc("create_group", {
    p_center: workspace.centerId,
    p_name: str(form.get("name")),
    p_course: str(form.get("course_id")),
    p_branch: str(form.get("branch_id")),
    p_mentor: optional(form.get("mentor_id")) ?? undefined,
    p_room_name: optional(form.get("room")) ?? undefined,
    p_capacity: Number(str(form.get("capacity"))) || undefined,
    p_start_date: optional(form.get("start_date")) ?? undefined,
    p_weekdays: weekdays,
    p_start_time: optional(form.get("start_time")) ?? undefined,
    p_end_time: optional(form.get("end_time")) ?? undefined,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: true, id: data ?? undefined };
}

// ------------------------------------------------------------------ students
const StudentSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the student's full name."),
  phone: z.string().trim().optional(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email or leave it empty.")]).optional(),
});

export async function addStudent(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const parsed = StudentSchema.safeParse({
    full_name: str(form.get("full_name")),
    phone: str(form.get("phone")),
    email: str(form.get("email")),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const chosenPlan = str(form.get("plan"));
  if (optional(form.get("group_id")) && (chosenPlan === "package" || chosenPlan === "course") && !money(form.get("plan_price"))) {
    return { error: "Enter the plan price in whole UZS." };
  }

  const due = Number(str(form.get("due_day")));
  const { data, error } = await supabase.rpc("create_student", {
    p_center: workspace.centerId,
    p_full_name: parsed.data.full_name,
    p_phone: parsed.data.phone || undefined,
    p_email: parsed.data.email || undefined,
    p_date_of_birth: optional(form.get("date_of_birth")) ?? undefined,
    p_branch: optional(form.get("branch_id")) ?? undefined,
    p_group: optional(form.get("group_id")) ?? undefined,
    p_monthly_fee: money(form.get("monthly_fee")) ?? undefined,
    p_discount_percent: Number(str(form.get("discount_percent"))) || 0,
    p_due_day: due >= 1 && due <= 28 ? due : 5,
    p_parent_name: optional(form.get("parent_name")) ?? undefined,
    p_parent_phone: optional(form.get("parent_phone")) ?? undefined,
    p_parent_relationship: optional(form.get("parent_relationship")) ?? undefined,
  });
  if (error) return { error: friendly(error.message) };
  // A package or whole-course plan chosen in the form: switch the new enrolment (0050).
  const plan = str(form.get("plan"));
  if (data && optional(form.get("group_id")) && (plan === "package" || plan === "course")) {
    const price = money(form.get("plan_price"));
    if (!price) return { error: "The student was added on monthly billing because the plan had no price. Set the plan on their page." };
    const { data: enr } = await supabase.from("enrollments").select("id").eq("student_id", data).eq("status", "active").limit(1).maybeSingle();
    if (enr && price) {
      const r = await supabase.rpc("set_billing_plan", {
        p_enrollment: enr.id, p_mode: plan, p_price: price, p_reason: "Chosen at enrolment",
        ...(plan === "package" ? { p_package_lessons: Number(str(form.get("plan_lessons"))) || 12 } : { p_instalments: Number(str(form.get("plan_instalments"))) || 1 }),
      });
      if (r.error) return { error: "The student was added on monthly billing; the plan could not be set. Change it on their page." };
    }
  }
  revalidatePath("/", "layout");
  return { ok: true, id: data ?? undefined };
}

// --------------------------------------------------------------------- staff
const STAFF_INVITE_ROLES = ["admin", "academic_manager", "mentor"] as const;

export async function inviteStaff(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const fullName = str(form.get("full_name"));
  const role = str(form.get("role"));
  if (fullName.length < 2) return { error: "Enter the person's full name." };
  if (!(STAFF_INVITE_ROLES as readonly string[]).includes(role)) return { error: "Choose a role." };
  const email = str(form.get("email"));
  if (email && !z.string().email().safeParse(email).success) return { error: "Enter a valid email or leave it empty." };

  const { data, error } = await supabase.rpc("invite_member", {
    p_center: workspace.centerId,
    p_role: role as (typeof STAFF_INVITE_ROLES)[number],
    p_full_name: fullName,
    p_email: email || undefined,
    p_phone: optional(form.get("phone")) ?? undefined,
    p_branch: optional(form.get("branch_id")) ?? undefined,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/staff");
  return { ok: true, link: `${siteUrl()}/join?code=${data?.[0]?.invite_code}` };
}

/** A fresh 14-day link for a pending invite; the old link stops working. */
export async function reissueInvite(membershipId: string): Promise<{ link?: string; expires?: string; error?: string }> {
  const { supabase } = await getStaffContext();
  const { data, error } = await supabase.rpc("reissue_invite", { p_membership: membershipId });
  if (error || !data) return { error: friendly(error?.message ?? "Could not make a new link.") };
  revalidatePath("/staff");
  revalidatePath("/students", "layout");
  return { link: `${siteUrl()}/join?code=${data}`, expires: new Date(Date.now() + 14 * 86400_000).toISOString() };
}

/** The owner renames the centre (RLS: owner only). */
/** Owner: centre name, phone, address and time zone (update_center_settings, 0038). */
export async function updateCenterSettings(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("update_center_settings", {
    p_center: workspace.centerId, p_name: str(form.get("name")), p_phone: str(form.get("phone")),
    p_address: str(form.get("address")), p_timezone: str(form.get("timezone")),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Changes the signed-in person's password after checking the current one. */
export async function changePassword(_: { ok?: boolean; error?: string } | undefined, form: FormData): Promise<{ ok?: boolean; error?: string }> {
  const { supabase } = await getStaffContext();
  const current = String(form.get("current") ?? "");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Passwords do not match." };
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (!email) return { error: "Something went wrong. Try again." };
  const answer = await guarded(email, () => supabase.auth.signInWithPassword({ email, password: current }));
  if (answer === "tries") return { error: TRIES };
  const { error: wrong } = answer;
  if (isBusy(wrong)) return { error: BUSY };
  if (wrong) return { error: "The current password is wrong." };
  const { error } = await patiently(() => supabase.auth.updateUser({ password }));
  if (isBusy(error)) return { error: LATER };
  if (isWeak(error)) return { error: WEAK };
  if (error) return { error: "Something went wrong. Try again." };
  return { ok: true };
}

/** Reminds a student's family about an unpaid fee (in-app), at most once a day. */
export async function remindPayment(invoiceId: string): Promise<{ sent?: number; error?: string }> {
  const { supabase } = await getStaffContext();
  const { data, error } = await supabase.rpc("remind_payment", { p_invoice: invoiceId });
  if (error) return { error: friendly(error.message.replace(/^.*?(This family)/, "$1")) };
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  revalidatePath("/payments", "layout"); // also the Debtors page
  return { sent: data ?? 0 };
}

// ---------------------------------------------------------- student logins
export async function inviteStudentLogin(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const studentId = str(form.get("student_id"));
  const { data: s } = await supabase.from("students").select("full_name, email, phone").eq("id", studentId).single();
  if (!s) return { error: "Student not found." };
  const { data, error } = await supabase.rpc("invite_member", {
    p_center: workspace.centerId, p_role: "student", p_full_name: s.full_name,
    p_email: s.email ?? undefined, p_phone: s.phone ?? undefined, p_student: studentId,
  });
  if (error) return { error: friendly(error.message) };
  // No revalidate here: the page refreshes when the link dialog is closed.
  return { ok: true, link: `${siteUrl()}/join?code=${data?.[0]?.invite_code}` };
}

/**
 * Starts a new password for a student who has no email (0097). The database
 * decides who may ask, for whom, and how often; the link goes to the Telegram
 * the student connected. Whoever asks never sees it, also not when it fails.
 */
export async function startPasswordReset(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  if (!(await recoveryReady())) return { error: "Password links can't be sent: the Telegram bot is not set up." };
  const { data, error } = await supabase.rpc("start_password_reset", { p_student: str(form.get("student_id")), p_checked_by: str(form.get("checked_by")) });
  if (error && error.code !== "PGRST202") return { error: friendly(error.message) };
  const reset = data?.[0]?.reset_id;
  if (!reset) return { error: "Password links aren't available yet." };   // app released before 0097
  if (!(await sendRecoveryLink(reset))) return { error: "Telegram did not take the message, so there is no link. Ask the student to open the Jamy bot, then try again." };
  return { ok: true };
}

export async function inviteParentLogin(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const guardianId = str(form.get("guardian_id"));
  const { data: g } = await supabase.from("guardians").select("full_name, phone, student_id").eq("id", guardianId).single();
  if (!g) return { error: "Parent not found." };
  const { data, error } = await supabase.rpc("invite_member", {
    p_center: workspace.centerId, p_role: "parent", p_full_name: g.full_name,
    p_phone: g.phone ?? undefined, p_guardian: guardianId,
  });
  if (error) return { error: friendly(error.message) };
  return { ok: true, link: `${siteUrl()}/join?code=${data?.[0]?.invite_code}` };
}

// -------------------------------------------------------------- attendance
const ATT = ["present", "late", "absent", "excused"] as const;

export async function saveAttendance(lessonId: string, marks: Record<string, string>): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const records = Object.entries(marks)
    .filter(([, status]) => (ATT as readonly string[]).includes(status))
    .map(([student_id, status]) => ({ student_id, status }));
  if (!records.length) return { error: "Mark at least one student." };
  const { error } = await supabase.rpc("mark_attendance", { p_lesson: lessonId, p_records: records });
  if (error) return { error: friendly(error.message) };
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  revalidatePath("/attendance");
  revalidatePath("/students", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------- payments
// Payments are recorded by hand; online payment is not part of Jamy (0073).
const METHODS = ["cash", "card", "bank_transfer", "uzum"] as const;

export async function recordPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const amount = money(form.get("amount"));
  const method = str(form.get("method"));
  if (!amount || amount <= 0) return { error: "Enter the amount received." };
  if (!(METHODS as readonly string[]).includes(method)) return { error: "Choose how it was paid." };
  const { data, error } = await supabase.rpc("record_payment", {
    p_invoice: str(form.get("invoice_id")),
    p_amount: amount,
    p_method: method as (typeof METHODS)[number],
    p_note: optional(form.get("note")) ?? undefined,
  });
  if (error) {
    if (/exceeds the remaining balance/i.test(error.message)) {
      const rest = error.message.match(/balance (\d+)/)?.[1];
      return { error: `That's more than what is owed${rest ? ` (${Number(rest).toLocaleString("en-US")} UZS)` : ""}.` };
    }
    return { error: friendly(error.message) };
  }
  revalidatePath("/payments", "layout"); // also the Debtors page
  revalidatePath("/students", "layout");
  revalidatePath("/dashboard");
  return { ok: true, id: data?.[0]?.payment_id, link: data?.[0]?.receipt_no };
}

/** Owner only: money back on one payment. A new ledger row, never an edit. */
export async function refundPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const amount = money(form.get("amount"));
  const reason = str(form.get("reason"));
  if (!str(form.get("payment_id"))) return { error: "Choose the payment to refund." };
  if (!amount || amount <= 0) return { error: "Enter the amount to refund." };
  if (reason.length < 3) return { error: "Write why the money is refunded." };
  const { data, error } = await supabase.rpc("refund_payment", {
    p_payment: str(form.get("payment_id")),
    p_amount: amount,
    p_reason: reason,
  });
  if (error) {
    if (/exceeds refundable/i.test(error.message)) {
      const rest = error.message.match(/refundable (-?\d+)/)?.[1];
      // A fixed key with a placeholder, so t() finds the uz and ru text.
      return rest
        ? { error: "That's more than can be refunded on this payment ({amount} UZS).", errorVars: { amount: Number(rest).toLocaleString("en-US") } }
        : { error: "That's more than can be refunded on this payment." };
    }
    if (/needs a reason/i.test(error.message)) return { error: "Write why the money is refunded." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/payments");
  revalidatePath("/students", "layout");
  revalidatePath("/dashboard");
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  return { ok: true, id: data?.[0]?.payment_id, link: data?.[0]?.receipt_no };
}

/** Owner or admin: cancel an invoice that should not exist. Needs a reason. */
export async function voidInvoice(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const reason = str(form.get("reason"));
  if (reason.length < 3) return { error: "Write why this invoice is cancelled." };
  const { error } = await supabase.rpc("void_invoice", { p_invoice: str(form.get("invoice_id")), p_reason: reason });
  if (error) {
    if (/refund the payments before voiding/i.test(error.message)) return { error: "Refund the payments on this invoice first." };
    if (/already void/i.test(error.message)) return { error: "This invoice is already cancelled." };
    if (/needs a reason/i.test(error.message)) return { error: "Write why this invoice is cancelled." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/payments");
  revalidatePath("/students", "layout");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Owner or admin: lower what is owed on one invoice without cash (a ledger row, never an edit). */
export async function creditInvoice(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const amount = money(form.get("amount"));
  if (!amount || amount <= 0) return { error: "Enter the credit amount." };
  const reason = str(form.get("reason"));
  if (!reason) return { error: "Choose a reason." };
  const { error } = await supabase.rpc("credit_invoice", {
    p_invoice: str(form.get("invoice_id")), p_amount: amount,
    p_reason: reason as "cancelled_lessons" | "promotion" | "goodwill" | "correction" | "other",
    p_note: optional(form.get("note")) ?? undefined,
  });
  if (error) {
    const left = error.message.match(/exceeds the remaining balance (-?\d+)/);
    if (left) return { error: "A credit can be at most what is still owed ({amount} UZS).", errorVars: { amount: Number(left[1]).toLocaleString("en-US") } };
    if (/write a note/i.test(error.message)) return { error: "Write a note for this reason." };
    if (/invoice is void/i.test(error.message)) return { error: "This invoice is cancelled." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/payments");
  revalidatePath("/students", "layout");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Owner or admin: undo a credit. Adds a reversal row; the amount is owed again. */
export async function undoCredit(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const note = str(form.get("note"));
  if (note.length < 3) return { error: "Write why the credit is undone." };
  const { error } = await supabase.rpc("undo_invoice_credit", { p_credit: str(form.get("credit_id")), p_note: note });
  if (error) {
    if (/already undone/i.test(error.message)) return { error: "This credit is already undone." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/payments");
  revalidatePath("/students", "layout");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Owner or admin: put an existing student or lead into a group; issues the first invoice. */
export async function enrollExisting(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const groupId = str(form.get("group_id"));
  if (!groupId) return { error: "Choose a group." };
  const fee = parseFee(str(form.get("monthly_fee")));
  if (fee === "invalid") return { error: "Enter the monthly fee as a whole number of UZS." };
  const discount = parseDiscount(str(form.get("discount_percent")));
  if (discount === "invalid") return { error: "Discount must be between 0 and 100." };
  const due = parseDueDay(str(form.get("due_day")));
  if (due === "invalid") return { error: "Due day must be between 1 and 28." };
  const start = str(form.get("start_date"));
  if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) return { error: "Choose a start date." };
  const { error } = await supabase.rpc("enroll_student", {
    p_student: str(form.get("student_id")),
    p_group: groupId,
    p_monthly_fee: fee ?? undefined,
    p_discount_percent: discount,
    p_due_day: due,
    p_start_date: start || undefined,
  });
  if (error) {
    if (/already enrolled/i.test(error.message)) return { error: "This student is already in that group." };
    if (/group is archived/i.test(error.message)) return { error: "That group is archived." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/students", "layout");
  revalidatePath("/groups", "layout");
  revalidatePath("/payments");
  return { ok: true };
}

export async function runMonthlyInvoices(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const period = str(form.get("period"));
  const { data, error } = await supabase.rpc("generate_invoices", { p_center: workspace.centerId, p_period: period });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/payments", "layout"); // also the Debtors page
  return { ok: true, link: String(data ?? 0) };
}

/** Owner only: automatic monthly invoices on or off for the centre. */
export async function setAutoBilling(on: boolean): Promise<{ error?: string }> {
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("set_auto_billing", { p_center: workspace.centerId, p_on: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/payments");
  return {};
}

// ---------------------------------------------------------------- language
export async function setLocale(locale: string) {
  const { supabase, userId } = await getStaffContext();   // any staff role (owner, admin, academic manager, mentor)
  if (!["en", "uz", "ru"].includes(locale)) return;
  await supabase.from("profiles").update({ locale }).eq("id", userId);
  revalidatePath("/", "layout");
}

// ------------------------------------------------------------------- mocks
const MODULES = ["reading", "listening", "writing", "speaking"] as const;
type Module = (typeof MODULES)[number];

export async function createMockSession(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("schedule_mocks", "grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase, workspace } = ctx;
  const date = str(form.get("date"));
  const time = str(form.get("time")) || "09:00";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { error: "Choose a date and time." };
  const modules = form.getAll("module").map(String).filter((m): m is Module => (MODULES as readonly string[]).includes(m));
  const { data, error } = await supabase.rpc("create_mock_session", {
    p_center: workspace.centerId,
    p_name: str(form.get("name")),
    p_group: str(form.get("group_id")),
    // Centre time (Asia/Tashkent, UTC+5, no DST)
    p_scheduled_at: `${date}T${time}:00+05:00`,
    p_examiner: optional(form.get("examiner_id")) ?? undefined,
    p_room: optional(form.get("room_id")) ?? undefined,
    p_modules: modules,
    p_version: optional(form.get("version")) ?? undefined,
  });
  if (error) return { error: friendly(error.message) };
  if (form.get("exam") === "multilevel" && data) {
    // the session already exists: retry once, and never tell the user to create it again
    let r = await supabase.rpc("set_mock_exam", { p_session: data, p_exam: "multilevel" });
    if (r.error) r = await supabase.rpc("set_mock_exam", { p_session: data, p_exam: "multilevel" });
    if (r.error) {
      console.error("set_mock_exam failed", r.error.message);
      revalidatePath("/mocks");
      return { error: "The mock was created but could not be set to Multilevel. Do not create it again; ask your admin to switch it.", id: data };
    }
  }
  revalidatePath("/mocks");
  return { ok: true, id: data ?? undefined };
}

export type MockRow = { student_id: string; absent: boolean } & Partial<Record<Module, number | null>>;

export async function saveMockResults(sessionId: string, rows: MockRow[], exam: "ielts" | "multilevel" = "ielts"): Promise<ActionState> {
  // scores are academic: the academic manager or the mentor examiner (0079); admins invigilate
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const ok = exam === "multilevel"
    ? (v: unknown) => v == null || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 75)
    : (v: unknown) => v == null || (typeof v === "number" && v >= 0 && v <= 9 && Number.isInteger(v * 2));
  if (!rows.every((r) => MODULES.every((m) => ok(r[m])))) {
    return { error: exam === "multilevel" ? "Multilevel scores are whole numbers from 0 to 75." : "Bands go from 0 to 9 in steps of 0.5." };
  }
  const { error } = await supabase.rpc("save_mock_results", { p_session: sessionId, p_records: rows });
  if (error) return { error: /0 to 75/.test(error.message) ? "Multilevel scores are whole numbers from 0 to 75." : friendly(error.message) };
  revalidatePath("/mocks", "layout");
  revalidatePath("/students", "layout");
  return { ok: true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Choose the library tests students take online in this session. */
export async function setMockTests(sessionId: string, reading: string | null, listening: string | null): Promise<ActionState> {
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const id = (v: string | null) => (v && UUID.test(v) ? v : null);
  const { error } = await supabase.rpc("set_mock_tests", { p_session: sessionId, p_reading: id(reading), p_listening: id(listening) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/mocks", "layout");
  return { ok: true };
}

/** Send finished results to students and parents. */
export async function releaseMockResults(sessionId: string): Promise<ActionState> {
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { data, error } = await supabase.rpc("release_mock_results", { p_session: sessionId });
  if (error) return { error: friendly(error.message) };
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  revalidatePath("/mocks", "layout");
  revalidatePath("/students", "layout");
  return data ? { ok: true } : { error: "No finished results to send yet." };
}

const INCIDENT_KINDS = ["late_arrival", "left_early", "technical", "misconduct", "other"] as const;

/** Invigilation: an incident during a mock (operational, never a score). */
export async function recordMockIncident(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("invigilate");
  if (!ctx) return { error: ROLE_CANNOT };
  const session = str(form.get("session_id"));
  const student = str(form.get("student_id"));
  const kind = str(form.get("kind"));
  const note = str(form.get("note"));
  if (!UUID.test(session)) return { error: "Something went wrong. Reload the page." };
  if (!(INCIDENT_KINDS as readonly string[]).includes(kind)) return { error: "Choose what happened." };
  if (note.length < 3) return { error: "Describe what happened." };
  const { error } = await ctx.supabase.rpc("record_mock_incident", {
    p_session: session, p_student: UUID.test(student) ? student : null, p_kind: kind, p_note: note,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/mocks/${session}`);
  return { ok: true };
}

/** Invigilation: present or absent at the mock. Refused once scores or an online test exist. */
export async function setMockAttendance(sessionId: string, studentId: string, absent: boolean): Promise<ActionState> {
  const ctx = await staffWith("invigilate");
  if (!ctx) return { error: ROLE_CANNOT };
  if (!UUID.test(sessionId) || !UUID.test(studentId)) return { error: "Something went wrong. Reload the page." };
  const { error } = await ctx.supabase.rpc("set_mock_attendance", { p_session: sessionId, p_student: studentId, p_absent: absent });
  if (error) {
    if (/scores are already entered/i.test(error.message)) return { error: "Scores are already entered for this student. Ask the academic team." };
    if (/online test/i.test(error.message)) return { error: "This student started an online test." };
    return { error: friendly(error.message) };
  }
  revalidatePath(`/mocks/${sessionId}`);
  return { ok: true };
}

// ---------------------------------------------------------------- homework
/** The fields of the "Set as homework" dialog. */
function assignFields(form: FormData): { due: string; note?: string; students?: string[] } | { error: string } {
  const due = dueAt(form), note = str(form.get("note"));
  if (!due) return { error: "Choose a due date." };
  if (note.length > 2000) return { error: "Keep the note under 2000 characters." };
  const students = form.getAll("students").map(String);
  if (form.get("for") === "students" && !students.length) return { error: "Choose at least one student." };
  return { due, note: note || undefined, students: form.get("for") === "students" ? students : undefined };
}

export async function assignLibraryItem(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const f = assignFields(form);
  if ("error" in f) return f;
  const { data, error } = await ctx.supabase.rpc("assign_library_item", { p_center: ctx.workspace.centerId, p_item: str(form.get("item_id")), p_group: str(form.get("group_id")),
    p_due_at: f.due, p_instructions: f.note, p_students: f.students });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true, id: data ?? undefined };
}

/** A whole Library test, or one of its parts ("section"). */
export async function assignLibraryTest(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const f = assignFields(form);
  if ("error" in f) return f;
  const [test, section] = str(form.get("test_part")).split("|");
  if (!UUID.test(test ?? "")) return { error: "Something went wrong. Reload the page." };
  const { data, error } = await ctx.supabase.rpc("assign_library_test", { p_center: ctx.workspace.centerId, p_test: test, p_section: section || null, p_group: str(form.get("group_id")),
    p_due_at: f.due, p_instructions: f.note, p_students: f.students });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true, id: data ?? undefined };
}

/** A Library set (0109): one RPC copies it for the centre and sets it. */
export async function assignLibrarySet(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const f = assignFields(form);
  if ("error" in f) return f;
  if (!UUID.test(str(form.get("set_id")))) return { error: "Something went wrong. Reload the page." };
  const { data, error } = await ctx.supabase.rpc("assign_library_set", { p_center: ctx.workspace.centerId, p_set: str(form.get("set_id")), p_group: str(form.get("group_id")),
    p_due_at: f.due, p_instructions: f.note, p_students: f.students });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true, id: data ?? undefined };
}

export async function reviewSubmission(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const score = Number(str(form.get("score")));
  if (!Number.isFinite(score) || score < 0 || score > 100) return { error: "Enter a score from 0 to 100." };
  const feedback = str(form.get("feedback"));
  if (feedback.length > 2000) return { error: "Keep the note under 2000 characters." };
  const assessment = str(form.get("assessment_id"));
  const bandText = str(form.get("band"));
  if (str(form.get("criteria")) === "incomplete") return { error: "Some criteria have no mark. Give every criterion a mark, or go back to the marks you started with." };
  if (bandText === "" && str(form.get("band_was"))) return { error: "The band is empty. Give a band from 0 to 9." };
  const band = bandText === "" ? undefined : Number(bandText);
  if (band !== undefined && !(Number.isFinite(band) && band >= 0 && band <= 9 && band * 2 === Math.floor(band * 2))) {
    return { error: "A band is 0 to 9 in steps of 0.5." };
  }
  let items: Json | undefined;
  try {
    const raw = str(form.get("items"));
    if (raw.length > 60_000) throw new Error("too long");
    items = raw ? (JSON.parse(raw) as Json) : undefined;   // the database checks every criterion
  } catch { return { error: "The marks by criterion could not be read. Reload the page." }; }
  let error;
  if (assessment && items) {
    // the mentor's own marks by criterion: a result of its own beside the AI's, which stays as it was. The database fills in
    // what the mentor left to this AI result, works out the band and the score, and says whether anything changed (0111).
    ({ error } = await supabase.rpc("correct_assessment", {
      p_submission: str(form.get("submission_id")), p_assessment: assessment, p_items: items, p_score: score, p_feedback: feedback,
      p_expected_release: str(form.get("expected_release")) || undefined, p_band: band,
    }));
  } else if (assessment) {
    // An AI result exists: the mark is recorded as an override of it, and
    // refused if someone else released a result since this dialog opened.
    ({ error } = await supabase.rpc("release_assessment", {
      p_submission: str(form.get("submission_id")), p_assessment: assessment, p_score: score, p_feedback: feedback,
      p_expected_release: str(form.get("expected_release")) || undefined, p_band: band,
    }));
  } else {
    ({ error } = await supabase.rpc("review_submission", { p_submission: str(form.get("submission_id")), p_score: score, p_feedback: feedback, p_band: band, ...(items ? { p_items: items } : {}) }));
  }
  if (error) return { error: friendly(error.message) };
  revalidatePath("/homework", "layout");
  revalidatePath("/students", "layout");
  return { ok: true };
}

export async function assignAssignment(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const f = assignFields(form);
  if ("error" in f) return f;
  const { data, error } = await ctx.supabase.rpc("set_homework", { p_assignment: str(form.get("assignment_id")), p_group: str(form.get("group_id")),
    p_due_at: f.due, p_note: f.note, p_students: f.students });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true, id: data ?? undefined };
}

export async function approveAssignment(id: string): Promise<ActionState> {
  const ctx = await staffWith("approve");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { error } = await supabase.rpc("approve_assignment", { p_assignment: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}

// ------------------------------------------------------------------ fee changes
const FEE_REASONS = ["sibling", "scholarship", "loyalty", "price_change", "correction", "other"] as const;

/** Owner or admin: change the fee or discount of an active enrolment, with a reason. */
export async function changeEnrollmentFee(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const fee = parseFee(str(form.get("monthly_fee")));
  if (fee === "invalid" || fee === null || fee > 1_000_000_000) return { error: "Enter the monthly fee as a whole number of UZS." };
  const enrollmentId = str(form.get("enrollment_id"));
  if (!/^[0-9a-f-]{36}$/i.test(enrollmentId)) return { error: "Choose the group." };
  const discount = parseDiscount(str(form.get("discount_percent")));
  if (discount === "invalid") return { error: "Discount must be between 0 and 100." };
  const reason = str(form.get("reason")) as (typeof FEE_REASONS)[number];
  if (!FEE_REASONS.includes(reason)) return { error: "Choose a reason." };
  const note = str(form.get("note"));
  if ((reason === "correction" || reason === "other") && !note) return { error: "Write a note for this reason." };
  const reprice = form.get("reprice_current") === "on";
  const { data, error } = await supabase.rpc("change_enrollment_fee", {
    p_enrollment: enrollmentId,
    p_monthly_fee: fee,
    p_discount_percent: discount,
    p_reason: reason,
    p_note: note || undefined,
    p_reprice_current: reprice,
  });
  if (error) {
    if (/nothing changed/i.test(error.message)) return { error: "Nothing changed." };
    if (/already has payments/i.test(error.message)) return { error: "An invoice from this month on already has payments. Change the fee from the next month, or refund first." };
    if (/two decimals/i.test(error.message)) return { error: "Discount must be between 0 and 100." };
    if (/only an active enrolment/i.test(error.message)) return { error: "Only an active enrolment can change its fee." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/students", "layout");
  revalidatePath("/payments");
  // count: invoices re-priced, or undefined when that was not asked for.
  return { ok: true, count: reprice ? (data?.[0]?.repriced ?? 0) : undefined };
}

// ------------------------------------------------------------------ expenses
// Owner only; record_expense and void_expense check it in the database.

export async function recordExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const spentOn = str(form.get("spent_on"));
  const category = str(form.get("category"));
  const amount = money(form.get("amount"));
  const description = str(form.get("description"));
  const corrects = optional(form.get("corrects"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn)) return { error: "Choose the date the money was spent." };
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) return { error: "Choose a category." };
  if (!amount || amount <= 0) return { error: "Enter the amount spent." };
  if (description.length < 2 || description.length > 500) return { error: "Describe the expense (2–500 characters)." };
  const { error } = await supabase.rpc("record_expense", {
    p_center: workspace.centerId, p_spent_on: spentOn, p_category: category, p_amount: amount, p_description: description,
    ...(corrects ? { p_corrects: corrects } : {}),
  });
  if (error) {
    if (/future/i.test(error.message)) return { error: "The date cannot be in the future." };
    if (/already void/i.test(error.message)) return { error: "That expense was already voided." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/finance");
  return { ok: true };
}

export async function voidExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const reason = str(form.get("reason"));
  if (reason.length < 3) return { error: "Give a reason for voiding." };
  const { error } = await supabase.rpc("void_expense", { p_expense: str(form.get("expense_id")), p_reason: reason });
  if (error) {
    if (/already void/i.test(error.message)) return { error: "That expense was already voided." };
    if (/approved payroll month/i.test(error.message)) return { error: "This salary was posted by an approved payroll month. Add a deduction to next month's pay instead." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/finance");
  return { ok: true };
}

// ------------------------------------------------------------------ payroll
// Owner and admins prepare; only the owner approves. The database checks both.
const PAY_KIND_VALUES = ["fixed", "per_lesson", "per_student", "fee_share", "none"] as const;
const STUDENT_COUNT_VALUES = ["on_first", "by_days", "by_lessons"] as const;

function payrollError(message: string): string {
  if (/a later month is already approved/i.test(message)) return "A later month is already approved.";
  if (/once it has ended/i.test(message)) return "You can approve this month once it has ended.";
  if (/approve \d{4}-\d{2} first/i.test(message)) return "Approve the previous month first: months are approved in order.";
  if (/already approved/i.test(message)) return "Payroll for this month is already approved. Use the next month.";
  if (/teacher or staff/i.test(message)) return "Choose a teacher or staff member of this centre.";
  if (/a year ahead/i.test(message)) return "A rule can start at most a year ahead.";
  if (/between 0 and 100/i.test(message)) return "The share must be between 0 and 100%.";
  if (/not started yet/i.test(message)) return "That month has not started yet.";
  if (/already removed/i.test(message)) return "That adjustment was already removed.";
  if (/switched off/i.test(message)) return "Payroll is switched off for this centre.";
  if (/group of this centre/i.test(message)) return "Choose a group of this centre.";
  if (/your own pay/i.test(message)) return "Only the owner can change your own pay.";
  return friendly(message);
}

export async function setPayRule(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const member = str(form.get("member_id"));
  const kind = str(form.get("kind")) as (typeof PAY_KIND_VALUES)[number];
  const startsOn = str(form.get("starts_on"));
  if (!UUID.test(member)) return { error: "Choose a teacher." };
  if (!PAY_KIND_VALUES.includes(kind)) return { error: "Choose how they are paid." };
  if (!/^\d{4}-\d{2}$/.test(startsOn)) return { error: "Choose the month the rule starts." };
  const base = money(form.get("base")) ?? 0;
  const rate = money(form.get("rate"));
  const percentRaw = str(form.get("percent")).replace(",", ".");
  const percent = percentRaw ? Number(percentRaw) : null;
  const count = str(form.get("student_count")) as (typeof STUDENT_COUNT_VALUES)[number];
  if (kind === "fixed" && base <= 0) return { error: "Enter the monthly amount." };
  if ((kind === "per_lesson" || kind === "per_student") && !rate) return { error: "Enter the rate." };
  if (kind === "per_student" && !STUDENT_COUNT_VALUES.includes(count)) return { error: "Choose how students are counted." };
  if (kind === "fee_share" && (percent === null || !Number.isFinite(percent) || percent <= 0 || percent > 100)) return { error: "The share must be between 0 and 100%." };
  if (base > 10_000_000_000 || (rate ?? 0) > 1_000_000_000) return { error: "That amount is too large." };
  const { error } = await supabase.rpc("set_pay_rule", {
    p_center: workspace.centerId, p_member: member, p_kind: kind, p_starts_on: `${startsOn}-01`,
    p_base: kind === "none" ? 0 : base,
    ...(kind === "per_lesson" || kind === "per_student" ? { p_rate: rate ?? undefined } : {}),
    ...(kind === "fee_share" ? { p_percent: percent ?? undefined } : {}),
    ...(kind === "per_student" ? { p_student_count: count } : {}),
    ...(optional(form.get("note")) ? { p_note: str(form.get("note")) } : {}),
    ...(UUID.test(str(form.get("group_id"))) ? { p_group: str(form.get("group_id")) } : {}),
  });
  if (error) return { error: payrollError(error.message) };
  revalidatePath("/payroll");
  return { ok: true };
}

export async function addPayAdjustment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const member = str(form.get("member_id"));
  const month = str(form.get("month"));
  const raw = str(form.get("amount"));
  const digits = raw.replace(/[^\d]/g, "");
  const amount = digits ? (/^\s*[-−–]/.test(raw) ? -1 : 1) * Number(digits) : 0;
  const reason = str(form.get("reason"));
  if (!UUID.test(member) || !/^\d{4}-\d{2}-01$/.test(month)) return { error: "Choose a teacher and month." };
  if (!amount) return { error: "Enter the amount (minus for a deduction)." };
  if (Math.abs(amount) > 10_000_000_000) return { error: "That amount is too large." };
  if (reason.length < 3) return { error: "Give a reason." };
  const { error } = await supabase.rpc("add_pay_adjustment", { p_center: workspace.centerId, p_member: member, p_month: month, p_amount: amount, p_reason: reason });
  if (error) return { error: payrollError(error.message) };
  revalidatePath("/payroll");
  return { ok: true };
}

export async function voidPayAdjustment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const reason = str(form.get("reason"));
  if (reason.length < 3) return { error: "Give a reason." };
  const { error } = await supabase.rpc("void_pay_adjustment", { p_adjustment: str(form.get("adjustment_id")), p_reason: reason });
  if (error) return { error: payrollError(error.message) };
  revalidatePath("/payroll");
  return { ok: true };
}

export async function approvePayroll(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const month = str(form.get("month"));
  if (!/^\d{4}-\d{2}-01$/.test(month)) return { error: "Choose the month." };
  const { data, error } = await supabase.rpc("approve_payroll", { p_center: workspace.centerId, p_month: month });
  if (error) return { error: payrollError(error.message) };
  revalidatePath("/payroll");
  revalidatePath("/finance");
  return { ok: true, count: data ?? 0 };
}

export async function setPayrollEnabled(on: boolean): Promise<{ error?: string }> {
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("set_payroll_enabled", { p_center: workspace.centerId, p_on: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return {};
}

// ------------------------------------------------------------- billing plans
export async function setBillingPlan(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const enrollment = str(form.get("enrollment_id"));
  const mode = str(form.get("mode"));
  const price = money(form.get("price"));
  const reason = str(form.get("reason"));
  const start = str(form.get("start"));
  if (!UUID.test(enrollment)) return { error: "Choose the group." };
  if (mode !== "monthly" && mode !== "package" && mode !== "course") return { error: "Choose a billing plan." };
  if (!price || price > 100_000_000_000) return { error: "Enter the price." };
  if (reason.length < 3) return { error: "Give a reason." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return { error: "Choose the start date." };
  const lessons = Number(str(form.get("lessons")));
  const instalments = Number(str(form.get("instalments")));
  if (mode === "package" && !(Number.isInteger(lessons) && lessons >= 1 && lessons <= 200)) return { error: "A package has 1 to 200 lessons." };
  const { data, error } = await supabase.rpc("set_billing_plan", {
    p_enrollment: enrollment, p_mode: mode, p_price: price, p_reason: reason, p_start: start,
    ...(mode === "package" ? { p_package_lessons: lessons } : {}),
    ...(mode === "course" ? { p_instalments: instalments || 1 } : {}),
  });
  if (error) {
    if (/this month at the earliest/i.test(error.message)) return { error: "A plan can start this month at the earliest." };
    if (/three months ahead/i.test(error.message)) return { error: "A plan can start at most three months ahead." };
    if (/change the fee instead/i.test(error.message)) return { error: "Already monthly: use Change fee or discount." };
    if (/only an active enrolment/i.test(error.message)) return { error: "Only an active enrolment can change its plan." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/students", "layout");
  revalidatePath("/payments");
  // count: invoices with money on them that were kept (shown on the success screen)
  return { ok: true, count: ((data as { kept?: unknown[] } | null)?.kept ?? []).length };
}

export async function setPackageRules(counting: string, notice: number): Promise<{ error?: string }> {
  const { supabase, workspace } = await getStaffContext();
  if (!["held", "held_except_excused", "attended"].includes(counting) || !(notice >= 0 && notice <= 10)) return { error: "Choose the package rules." };
  const { error } = await supabase.rpc("set_package_rules", {
    p_center: workspace.centerId, p_counting: counting as "held" | "held_except_excused" | "attended", p_notice: notice,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/payments");
  return {};
}

// ------------------------------------------------------------- coins
export async function saveCoinRules(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const rules: Record<string, number | string> = {};
  for (const k of ["attendance", "homework_on_time", "homework_score", "homework_score_min", "mock_completed", "personal_best", "manual_weekly_cap", "streak_4", "streak_8", "streak_freezes", "expiry_months", "fee_prize_cap"]) {
    const v = Number(str(form.get(k)));
    if (!Number.isInteger(v) || v < 0) return { error: "Coin amounts are whole numbers, 0 or more." };
    rules[k] = v;
  }
  rules.ranking = form.get("ranking") === "off" ? "off" : "group";
  const { error } = await supabase.rpc("set_coin_rules", { p_center: workspace.centerId, p_enabled: form.get("enabled") === "on", p_rules: rules });
  if (error) {
    if (/whole number|0 to|free misses|0 \(forever\)/i.test(error.message)) return { error: "An amount is out of range." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

export async function giveCoins(_: ActionState, form: FormData): Promise<ActionState> {
  // coins come automatically; by hand only the academic manager, with a reason (0079)
  const ctx = await staffWith("adjust_coins");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const student = str(form.get("student_id"));
  const raw = str(form.get("amount"));
  const amount = Number(raw.replace(/[−–]/, "-"));
  const note = str(form.get("note"));
  if (!UUID.test(student)) return { error: "Choose a student." };
  if (!Number.isInteger(amount) || amount === 0) return { error: "Enter a whole number of coins (minus to take away)." };
  if (note.length < 10) return { error: "Give a reason of at least 10 characters." };
  const { error } = await supabase.rpc("give_coins", { p_student: student, p_amount: amount, p_note: note });
  if (error) {
    const cap = error.message.match(/weekly limit reached: (\d+) of (\d+)/i);
    if (cap) return { error: "Weekly limit reached: {given} of {cap} coins given this week.", errorVars: { given: cap[1], cap: cap[2] } };
    if (/only staff/i.test(error.message)) return { error: "Only staff can take coins away." };
    const left = error.message.match(/has only (\d+) coins/i);
    if (left) return { error: "The student has only {n} coins.", errorVars: { n: left[1] } };
    if (/switched off/i.test(error.message)) return { error: "Coins are switched off for this centre." };
    if (/at least 10 characters/i.test(error.message)) return { error: "Give a reason of at least 10 characters." };
    if (/forbidden/i.test(error.message)) return { error: COINS_NOT_ALLOWED };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

export async function reverseCoins(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("adjust_coins");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const note = str(form.get("note"));
  if (note.length < 10) return { error: "Give a reason of at least 10 characters." };
  const { error } = await supabase.rpc("reverse_coins", { p_entry: str(form.get("entry_id")), p_note: note });
  if (error) {
    if (/already reversed/i.test(error.message)) return { error: "Already corrected." };
    if (/already spent/i.test(error.message)) return { error: "The student has already spent these coins. Take away a smaller amount with Give coins instead." };
    if (/at least 10 characters/i.test(error.message)) return { error: "Give a reason of at least 10 characters." };
    if (/forbidden/i.test(error.message)) return { error: COINS_NOT_ALLOWED };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

const COINS_NOT_ALLOWED = "The owner has not allowed you to adjust coins by hand.";

/** Owner: allow or stop an academic manager adjusting coins by hand (0079 C1). Audited. */
export async function setCoinAdjuster(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  if (workspace.role !== "owner") return { error: ROLE_CANNOT };
  const membership = str(form.get("membership_id"));
  const allowed = str(form.get("allowed")) === "1";
  const reason = str(form.get("reason"));
  if (!UUID.test(membership)) return { error: "Could not save. Please try again." };
  if (reason.length < 10) return { error: "Give a reason of at least 10 characters." };
  const { error } = await supabase.rpc("set_coin_adjuster", { p_membership: membership, p_allowed: allowed, p_reason: reason });
  if (error) {
    if (/only an academic manager/i.test(error.message)) return { error: "Only an academic manager can be allowed to adjust coins." };
    if (/not active/i.test(error.message)) return { error: "This academic manager has not joined yet." };
    if (/at least 10 characters/i.test(error.message)) return { error: "Give a reason of at least 10 characters." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

export async function saveShopItem(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const name = str(form.get("name"));
  const price = Number(str(form.get("price")));
  const stockRaw = str(form.get("stock"));
  const stock = stockRaw === "" ? null : Number(stockRaw);
  if (name.length < 2) return { error: "Name the prize." };
  if (!Number.isInteger(price) || price < 1 || price > 100000) return { error: "Price is 1 to 100,000 coins." };
  if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return { error: "Stock is a whole number, or empty for unlimited." };
  const feeRaw = str(form.get("fee_percent"));
  const fee = feeRaw === "" ? null : Number(feeRaw);
  if (fee !== null && (!Number.isInteger(fee) || fee < 1)) return { error: "The fee discount is a whole percent." };
  const item = str(form.get("item_id"));
  const { error } = await supabase.rpc("save_shop_item", {
    p_center: workspace.centerId, p_name: name, p_price: price, p_active: form.get("active") !== "off",
    ...(UUID.test(item) ? { p_item: item } : {}), ...(stock !== null ? { p_stock: stock } : {}),
    ...(optional(form.get("description")) ? { p_description: str(form.get("description")) } : {}),
    ...(fee !== null ? { p_fee_percent: fee } : {}),
  });
  if (error) {
    const cap = error.message.match(/1 to (\d+) percent/);
    if (cap) return { error: "The fee discount can be 1 to {n} percent. The owner sets the limit in coin rules.", errorVars: { n: cap[1] } };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

export async function decidePrize(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const approve = form.get("approve") === "yes";
  const note = str(form.get("note"));
  if (!approve && note.length < 3) return { error: "Give a reason." };
  const { error } = await supabase.rpc("decide_prize", { p_redemption: str(form.get("redemption_id")), p_approve: approve, ...(note ? { p_note: note } : {}) });
  if (error) {
    if (/already decided/i.test(error.message)) return { error: "Someone already decided this request." };
    if (/no unpaid invoice/i.test(error.message)) return { error: "This student has no unpaid invoice to take the discount from. Hand it over once the next invoice is issued." };
    if (/most fee discount allowed/i.test(error.message)) return { error: "This invoice already has the most fee discount allowed. Hand it over after the next invoice is issued." };
    return { error: friendly(error.message) };
  }
  revalidatePath("/coins");
  return { ok: true };
}

// ------------------------------------------------------------- discount rules
export async function saveDiscountRule(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const name = str(form.get("name"));
  const percent = Number(str(form.get("percent")).replace(",", "."));
  const reason = str(form.get("reason")) as (typeof FEE_REASONS)[number];
  const rule = str(form.get("rule_id"));
  if (name.length < 2) return { error: "Name the discount." };
  if (!(percent > 0 && percent <= 100)) return { error: "Discount must be between 0 and 100." };
  if (!FEE_REASONS.includes(reason) || reason === "correction") return { error: "Choose a reason." };
  const { error } = await supabase.rpc("save_discount_rule", {
    p_center: workspace.centerId, p_name: name, p_percent: percent, p_reason: reason,
    p_active: form.get("active") !== "off", ...(UUID.test(rule) ? { p_rule: rule } : {}),
  });
  if (error) return { error: /already exists/i.test(error.message) ? "A discount with this name already exists." : friendly(error.message) };
  revalidatePath("/settings");
  return { ok: true };
}

export async function setWeeklyReport(on: boolean): Promise<{ error?: string }> {
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("set_weekly_report", { p_center: workspace.centerId, p_on: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings");
  return {};
}

const LEAVE_REASONS = ["price", "schedule", "results", "teacher", "moved", "other_centre", "finished", "break", "other"] as const;
export type LeaveState = {
  error?: string; ok?: boolean; voided?: number; studentLeft?: boolean;
  kept?: { invoice_id: string; period: string; kind: string; seq: number | null; amount: number; paid: number }[];
} | undefined;

/** Owner or admin: the student leaves a group (end_enrollment, 0064). */
export async function endEnrollment(_: LeaveState, form: FormData): Promise<LeaveState> {
  const { supabase } = await getStaffContext();
  const enrollmentId = str(form.get("enrollment_id"));
  if (!/^[0-9a-f-]{36}$/i.test(enrollmentId)) return { error: "Choose the group." };
  const lastDay = str(form.get("last_day"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) return { error: "Choose the last day." };
  const status = str(form.get("status")) || "dropped";
  if (!["dropped", "completed", "paused"].includes(status)) return { error: "Choose whether the student left, finished or is taking a break." };
  // finishing and a break carry their own reason; leaving needs one from the list
  const reason = (status === "completed" ? "finished" : status === "paused" ? "break" : str(form.get("reason"))) as (typeof LEAVE_REASONS)[number];
  if (!LEAVE_REASONS.includes(reason)) return { error: "Choose why the student is leaving." };
  const note = str(form.get("note"));
  if (reason === "other" && note.length < 3) return { error: "Say why in the note." };
  if (note.length > 500) return { error: "Keep the note under 500 characters." };
  const { data, error } = await supabase.rpc("end_enrollment", { p_enrollment: enrollmentId, p_last_day: lastDay, p_reason: reason, p_note: note || undefined, p_status: status });
  if (error) {
    if (/already ended/i.test(error.message)) return { error: "This enrolment has already ended." };
    if (/before the student joined/i.test(error.message)) return { error: "The last day is before the student joined." };
    if (/three months ago/i.test(error.message)) return { error: "The last day can be at most three months ago." };
    if (/two months ahead/i.test(error.message)) return { error: "The last day can be at most two months ahead." };
    return { error: friendly(error.message) };
  }
  // No revalidatePath here: in a server action it also re-renders the current
  // page, and the dialog would vanish with its enrolment before showing the
  // result. Closing the dialog refreshes the page; other pages load fresh.
  const r = (data ?? {}) as { voided?: number; kept?: NonNullable<LeaveState>["kept"]; student_left?: boolean };
  return { ok: true, voided: r.voided ?? 0, kept: r.kept ?? [], studentLeft: !!r.student_left };
}


// ------------------------------------------------------------ parent Telegram
// Owner/admin only; the database checks it (issue/attach/revoke_telegram_link).
// Before migrations 0031/0032 are applied the functions do not exist: say
// the bot is not set up instead of showing a database message.
const tgFriendly = (m: string) =>
  /could not find the function|does not exist|schema cache/i.test(m) ? "The Telegram bot is not set up yet." : friendly(m);
export async function issueTelegramLink(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const ready = await telegramReadiness();
  if (!ready.ready || !ready.username) return { error: "The Telegram bot is not set up yet." };
  const bot = ready.username;
  const { data, error } = await supabase.rpc("issue_telegram_link", { p_guardian: str(form.get("guardian_id")) });
  if (error) return { error: tgFriendly(error.message) };
  const token = data?.[0]?.token;
  if (!token) return { error: "Couldn't create the link." };
  // No revalidatePath here: the family row's key changes when its parent
  // account is created, which would unmount the dialog showing the link.
  // The dialog refreshes the page when it is closed.
  return { ok: true, link: `https://t.me/${bot}?start=${token}` };
}

export async function revokeTelegramLink(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const { error } = await supabase.rpc("revoke_telegram_link", { p_membership: str(form.get("membership_id")) });
  if (error) return { error: tgFriendly(error.message) };
  revalidatePath("/parents");
  return { ok: true };
}

// ------------------------------------------------- students, groups, lessons
// The database re-checks every role (0035): owner/admin for students and
// enrolments, owner/admin/academic manager for groups and lessons.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;
const TASHKENT = "+05:00";   // Asia/Tashkent has no daylight saving

function clash(message: string): string {
  if (/schedule conflict/i.test(message)) return message.replace(/^.*schedule conflict/i, "Schedule conflict");
  return friendly(message);
}

export async function updateStudent(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const id = str(form.get("student_id"));
  const dob = str(form.get("date_of_birth"));
  const { error } = await supabase.rpc("update_student", {
    p_student: id, p_full_name: str(form.get("full_name")), p_phone: str(form.get("phone")), p_email: str(form.get("email")),
    p_date_of_birth: ISO_DATE.test(dob) ? dob : null, p_branch: optional(form.get("branch_id")), p_notes: str(form.get("notes")),
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/students/${id}`);
  revalidatePath("/students");
  return { ok: true };
}

export async function saveGuardian(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const id = str(form.get("student_id"));
  const { error } = await supabase.rpc("save_guardian", {
    p_student: id, p_guardian: optional(form.get("guardian_id")), p_full_name: str(form.get("full_name")),
    p_phone: str(form.get("phone")), p_relationship: str(form.get("relationship")), p_is_primary: form.get("is_primary") === "on",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/students/${id}`);
  revalidatePath("/parents");
  return { ok: true };
}

export async function attachGuardianToParent(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  // Same name or phone proves nothing: the admin confirms it is the same person.
  if (form.get("confirm_same_person") !== "on") return { error: "Confirm that you checked this is the same parent." };
  if (!str(form.get("guardian_id"))) return { error: "Choose the child's parent record to add." };
  const { error } = await supabase.rpc("attach_guardian_to_parent", {
    p_guardian: str(form.get("guardian_id")), p_parent: str(form.get("membership_id")),
  });
  if (error) return { error: tgFriendly(error.message) };
  revalidatePath("/parents");
  return { ok: true };
}

export async function transferStudent(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const date = str(form.get("date"));
  if (!ISO_DATE.test(date)) return { error: "Choose the date of the move." };
  const to = str(form.get("to_group"));
  if (!to) return { error: "Choose the new group." };
  const { error } = await supabase.rpc("transfer_student", {
    p_enrollment: str(form.get("enrollment_id")), p_to_group: to, p_date: date, p_keep_fee: form.get("keep_fee") === "on",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/students/${str(form.get("student_id"))}`);
  revalidatePath("/students");
  revalidatePath("/groups", "layout");
  return { ok: true };
}

export async function updateGroup(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const id = str(form.get("group_id"));
  const cap = str(form.get("capacity"));
  const { error } = await supabase.rpc("update_group", {
    p_group: id, p_name: str(form.get("name")), p_mentor: optional(form.get("mentor_id")),
    p_room_name: str(form.get("room")), p_capacity: cap ? Number(cap) : null,
  });
  if (error) return { error: clash(error.message) };
  revalidatePath(`/groups/${id}`);
  revalidatePath("/groups");
  return { ok: true };
}

export async function updateGroupSchedule(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const id = str(form.get("group_id"));
  const days = form.getAll("weekday").map((d) => Number(d)).filter((d) => d >= 1 && d <= 7);
  const from = str(form.get("from")), start = str(form.get("start_time")), end = str(form.get("end_time"));
  if (!days.length) return { error: "Choose at least one day." };
  if (!ISO_DATE.test(from)) return { error: "Choose the date the new timetable starts." };
  if (!HHMM.test(start) || !HHMM.test(end)) return { error: "Set a start and end time for the lessons." };
  const { error } = await supabase.rpc("update_group_schedule", { p_group: id, p_weekdays: days, p_start_time: start, p_end_time: end, p_from: from });
  if (error) return { error: clash(error.message) };
  revalidatePath(`/groups/${id}`);
  revalidatePath("/schedule");
  return { ok: true };
}

export async function cancelLesson(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const { error } = await supabase.rpc("cancel_lesson", { p_lesson: str(form.get("lesson_id")), p_reason: str(form.get("reason")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/groups/${str(form.get("group_id"))}`);
  revalidatePath("/schedule");
  return { ok: true };
}

export async function moveLesson(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const date = str(form.get("date")), start = str(form.get("start_time")), end = str(form.get("end_time"));
  if (!ISO_DATE.test(date) || !HHMM.test(start) || !HHMM.test(end)) return { error: "Set the new date and times." };
  const { error } = await supabase.rpc("move_lesson", {
    p_lesson: str(form.get("lesson_id")), p_starts_at: `${date}T${start}:00${TASHKENT}`, p_ends_at: `${date}T${end}:00${TASHKENT}`,
  });
  if (error) return { error: clash(error.message) };
  revalidatePath(`/groups/${str(form.get("group_id"))}`);
  revalidatePath("/schedule");
  return { ok: true };
}

/** Announcement to the whole centre or one group (0069). The database checks who may send and to whom. */
export async function sendAnnouncement(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const to = str(form.get("to"));
  const body = str(form.get("body"));
  if (to !== "centre" && !UUID.test(to)) return { error: "Choose who gets the message." };
  if (body.length < 3) return { error: "Write the message." };
  if (body.length > 1000) return { error: "Keep the message under 1,000 characters." };
  const { data, error } = await supabase.rpc("send_announcement", { p_center: workspace.centerId, p_group: to === "centre" ? null : to, p_body: body });
  if (error) {
    if (/daily limit/i.test(error.message)) return { error: "Your centre has sent 20 announcements in the last 24 hours. Try again later." };
    if (/only staff/i.test(error.message)) return { error: "Only staff can write to the whole centre." };
    return { error: friendly(error.message) };
  }
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  revalidatePath("/announcements");
  return { ok: true, count: data ?? 0 };
}

/** Optional note from a teacher to a student's parents (0070). The database checks it is their student. */
export async function addStudentComment(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const student = str(form.get("student_id"));
  const body = str(form.get("body"));
  if (!UUID.test(student)) return { error: "Choose a student." };
  if (body.length < 3) return { error: "Write the comment." };
  if (body.length > 1000) return { error: "Keep the comment under 1,000 characters." };
  const { data, error } = await supabase.rpc("add_student_comment", { p_student: student, p_body: body });
  if (error) {
    if (/daily limit/i.test(error.message)) return { error: "You can write 3 comments a day for one student." };
    return { error: friendly(error.message) };
  }
  after(kickTelegramDispatch);   // committed: tell linked parents on Telegram now
  revalidatePath(`/students/${student}`);
  return { ok: true, count: data ?? 0 };
}
