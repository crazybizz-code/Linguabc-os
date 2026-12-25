"use server";

import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FormCopy } from "./copy";

export type FormError = keyof FormCopy["errors"];
export type SubmitResult = { entry: string } | { error: FormError };
export type FinishResult = { correct: number; total: number; level: string } | { error: FormError };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function reason(message: string): FormError {
  const m = /lead form: (name|phone|comment|busy|closed|finished)/.exec(message);
  if (m) return m[1] as FormError;
  console.error("lead form:", message);
  return "other";
}

/** The visitor's address for the rate limit, never stored in the clear. */
async function addressHash(): Promise<string | undefined> {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return ip && key ? createHmac("sha256", key).update(`lead-form:${ip}`).digest("hex") : undefined;
}

export async function submitLeadForm(input: { slug: string; name: string; phone: string; comment: string; source: string; website: string }): Promise<SubmitResult> {
  // A field people cannot see: only scripts fill it in. They get an ordinary refusal.
  if (text(input?.website, 10)) return { error: "other" };
  const admin = createAdminClient();
  if (!admin) return { error: "other" };
  const { data, error } = await admin.rpc("lead_form_submit", {
    p_slug: text(input?.slug, 60),
    p_full_name: text(input?.name, 200),
    p_phone: text(input?.phone, 40),
    p_source: text(input?.source, 20),
    p_comment: text(input?.comment, 600),
    p_ip_hash: await addressHash(),
  });
  if (error || !data) return { error: reason(error?.message ?? "no entry") };
  return { entry: data };
}

export async function finishLeadTest(entry: string, answers: Record<string, number>): Promise<FinishResult> {
  if (!/^[0-9a-f-]{36}$/.test(text(entry, 40))) return { error: "finished" };
  // Only what the test can hold: up to 100 question numbers with a choice each.
  const clean = Object.fromEntries(Object.entries(answers ?? {}).slice(0, 100)
    .filter(([k, v]) => /^\d{1,3}$/.test(k) && Number.isInteger(v) && v >= 0 && v <= 3));
  const admin = createAdminClient();
  if (!admin) return { error: "other" };
  const { data, error } = await admin.rpc("lead_form_finish", { p_entry: entry, p_answers: clean });
  if (error || !data) return { error: reason(error?.message ?? "no result") };
  return data;
}
