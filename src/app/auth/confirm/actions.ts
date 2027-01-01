"use server";

import { redirect } from "next/navigation";
import { linkFailed, readEmailLink } from "@/lib/auth/email-links";
import { finishOnboarding } from "@/lib/auth/workspace";
import { createClient } from "@/lib/supabase/server";

/** Uses the link: Supabase Auth checks the token, once, and starts the session in this browser. */
export async function openEmailLink(form: FormData) {
  const link = readEmailLink((name) => form.get(name));
  if (!link) redirect(linkFailed(form.get("type") === "recovery"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: link.token_hash, type: link.type });
  // Auth didn't answer, so the link is not used up: the same page again
  if (error && (!error.status || error.status >= 500 || error.status === 429)) redirect(`/auth/confirm?${new URLSearchParams({ ...link, again: "1" })}`);
  if (error || !data.user) redirect(linkFailed(link.type === "recovery"));
  const problem = link.type === "recovery" ? null : await finishOnboarding(supabase, data.user);
  redirect(problem ? `/?notice=${encodeURIComponent(problem)}` : link.next);
}
