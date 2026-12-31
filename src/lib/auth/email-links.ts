import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNext } from "@/lib/safe-next";

const TYPES: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

export const RESET_PAGE = "/reset-password";

/** What a link in one of our emails (supabase/email-templates) asks for, or null when it is not one of ours. */
export function readEmailLink(get: (name: string) => unknown): { token_hash: string; type: EmailOtpType; next: string } | null {
  const token = get("token_hash"), type = TYPES.find((t) => t === get("type"));
  if (typeof token !== "string" || !token || !type) return null;
  return { token_hash: token, type, next: safeNext(get("next") ?? (type === "recovery" ? RESET_PAGE : "/")) };
}

/** Where a link that can't be used leads: a page that says so and offers the next step, never a bare login form. */
export const linkFailed = (recovery: boolean) => (recovery ? "/forgot-password?expired=1" : "/login?expired=1");
