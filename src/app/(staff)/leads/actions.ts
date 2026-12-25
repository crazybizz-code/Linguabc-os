"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth/current";
import { Constants } from "@/lib/supabase/database.types";
import { publicDbError } from "@/lib/db-error";
import type { ActionState } from "../actions";

type Source = (typeof Constants.public.Enums.lead_source)[number];
type Stage = (typeof Constants.public.Enums.lead_stage)[number];
type LostReason = (typeof Constants.public.Enums.lead_lost_reason)[number];

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const optional = (v: FormDataEntryValue | null) => str(v) || undefined;
const date = (v: FormDataEntryValue | null) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : undefined);
const uuid = (v: FormDataEntryValue | null) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str(v)) ? str(v) : undefined;
const oneOf = <T extends string>(list: readonly T[], v: FormDataEntryValue | null) =>
  (list as readonly string[]).includes(str(v)) ? (str(v) as T) : undefined;

/** Database messages to sentences an admin can act on (English keys for t()). */
function friendly(message: string): ActionState {
  const dup = message.match(/duplicate phone: lead ([0-9a-f-]{36})/i);
  if (dup) return { error: "A lead with this phone number already exists.", link: `/leads/${dup[1]}` };
  if (/duplicate phone: a student or parent/i.test(message)) return { error: "A student or parent already has this phone number." };
  if (/forbidden|row-level security|permission/i.test(message)) return { error: "You don't have permission to do that." };
  if (/enter the name/i.test(message)) return { error: "Enter the name." };
  if (/lost lead needs a reason/i.test(message)) return { error: "Choose why the lead was lost." };
  if (/book a trial lesson first/i.test(message)) return { error: "Book a trial lesson first." };
  if (/lead is closed/i.test(message)) return { error: "This lead is closed. Reopen it first." };
  if (/scheduled lesson in the future/i.test(message)) return { error: "Choose a lesson that hasn't started yet." };
  if (/choose a group/i.test(message)) return { error: "Choose a group." };
  if (/write a note/i.test(message)) return { error: "Write a note." };
  if (/group is full/i.test(message)) return { error: "This group is full." };
  if (/already (in|enrolled in) (that|this) group/i.test(message)) return { error: "This student is already in that group." };
  if (/already enrolled/i.test(message)) return { error: "This lead is already enrolled." };
  return { error: publicDbError(message) };
}

function done(id?: string): ActionState {
  revalidatePath("/leads", "layout");
  if (id) revalidatePath(`/leads/${id}`);
  return { ok: true, id };
}

export async function createLead(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const name = str(form.get("full_name"));
  if (name.length < 2) return { error: "Enter the name." };
  const { data, error } = await supabase.rpc("create_lead", {
    p_center: workspace.centerId,
    p_full_name: name,
    p_phone: optional(form.get("phone")),
    p_source: oneOf<Source>(Constants.public.Enums.lead_source, form.get("source")) ?? "other",
    p_contact_name: optional(form.get("contact_name")),
    p_source_note: optional(form.get("source_note")),
    p_course: uuid(form.get("course_id")),
    p_branch: uuid(form.get("branch_id")),
    p_level: optional(form.get("level")),
    p_next_follow_up: date(form.get("next_follow_up_on")),
    p_note: optional(form.get("note")),
    p_allow_duplicate: form.get("allow_duplicate") === "on",
  });
  if (error) return friendly(error.message);
  return done(data ?? undefined);
}

export async function addLeadNote(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const lead = uuid(form.get("lead_id"));
  const note = str(form.get("note"));
  if (!lead) return { error: "Lead not found." };
  if (!note) return { error: "Write a note." };
  const { error } = await supabase.rpc("add_lead_note", { p_lead: lead, p_note: note, p_next_follow_up: date(form.get("next_follow_up_on")) });
  if (error) return friendly(error.message);
  return done(lead);
}

export async function moveLead(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const lead = uuid(form.get("lead_id"));
  const stage = oneOf<Stage>(Constants.public.Enums.lead_stage, form.get("stage"));
  if (!lead) return { error: "Lead not found." };
  if (!stage || stage === "enrolled") return { error: "Choose a stage." };
  const lostReason = oneOf<LostReason>(Constants.public.Enums.lead_lost_reason, form.get("lost_reason"));
  if (stage === "lost" && !lostReason) return { error: "Choose why the lead was lost." };
  const { error } = await supabase.rpc("move_lead", {
    p_lead: lead,
    p_stage: stage,
    p_note: optional(form.get("note")),
    p_lost_reason: lostReason,
    p_next_follow_up: date(form.get("next_follow_up_on")),
  });
  if (error) return friendly(error.message);
  return done(lead);
}

export async function bookTrial(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const lead = uuid(form.get("lead_id"));
  const lesson = uuid(form.get("lesson_id"));
  if (!lead) return { error: "Lead not found." };
  if (!lesson) return { error: "Choose a lesson." };
  const { error } = await supabase.rpc("book_trial", { p_lead: lead, p_lesson: lesson });
  if (error) return friendly(error.message);
  return done(lead);
}

export async function convertLead(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const lead = uuid(form.get("lead_id"));
  const group = uuid(form.get("group_id"));
  if (!lead) return { error: "Lead not found." };
  if (!group) return { error: "Choose a group." };
  const feeText = str(form.get("monthly_fee")).replace(/[\s,.]/g, "");
  if (feeText && !/^\d{1,10}$/.test(feeText)) return { error: "Enter the monthly fee as a whole number of UZS." };
  const discountText = str(form.get("discount_percent")).replace(",", ".") || "0";
  const discount = Number(discountText);
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(discountText) || discount > 100) return { error: "Discount must be between 0 and 100." };
  const dueDay = Number(str(form.get("due_day")) || 5);
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) return { error: "Due day must be between 1 and 28." };
  const { data, error } = await supabase.rpc("convert_lead", {
    p_lead: lead,
    p_group: group,
    p_monthly_fee: feeText ? Number(feeText) : undefined,
    p_discount_percent: discount,
    p_due_day: dueDay,
    p_parent_relationship: oneOf(["mother", "father", "guardian", "other"] as const, form.get("parent_relationship")),
    p_start: date(form.get("start_date")),
  });
  if (error) return friendly(error.message);
  revalidatePath("/", "layout");
  redirect(`/students/${data}`);
}

/** The public form at /c/<slug>: on or off, with or without the level test (0089). */
export async function saveLeadForm(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("save_lead_form", {
    p_center: workspace.centerId,
    p_enabled: form.get("enabled") === "on",
    p_with_test: form.get("with_test") === "on",
  });
  if (error) return friendly(error.message);
  return done();
}
