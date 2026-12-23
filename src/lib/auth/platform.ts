import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLocale, translator, type Locale } from "@/i18n";
import { requireSecondStep } from "./current";

/** Whether the signed-in user is a Jamy platform admin (the database decides). */
export const isPlatformAdmin = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("am_platform_admin");
  return data === true;
});

/**
 * Context for the Jamy platform area (/platform). It does not depend on any
 * centre membership: a Jamy admin need not belong to a centre, and the
 * platform pages never act in a centre's name. Anyone who is not a platform
 * admin gets a 404. The database re-checks every platform RPC
 * (app.is_platform_admin).
 */
export const getPlatformContext = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  await requireSecondStep(supabase);
  if (!(await isPlatformAdmin())) notFound();
  const { data: profile } = await supabase.from("profiles").select("locale, full_name").eq("id", userId).maybeSingle();
  const locale: Locale = isLocale(profile?.locale) ? profile.locale : "uz";
  return { supabase, userId, locale, t: translator(locale), name: profile?.full_name ?? "" };
});
