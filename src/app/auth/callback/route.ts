import { NextResponse, type NextRequest } from "next/server";
import { linkFailed, RESET_PAGE } from "@/lib/auth/email-links";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import { finishOnboarding } from "@/lib/auth/workspace";

/**
 * Landing point for links in Supabase's default auth emails. Exchanges the
 * one-time code for a session, then finishes any pending centre creation or
 * invitation. The code works only in the browser that asked for the email, so
 * our own templates use /auth/confirm instead (supabase/email-templates).
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/";
  const next = safeNext(nextParam);

  // no code: Supabase refused the link (used or expired)
  const failed = () => NextResponse.redirect(new URL(linkFailed(next === RESET_PAGE), url.origin));
  if (!code) return failed();

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return failed();

  const problem = await finishOnboarding(supabase, data.user);
  const target = problem ? `/?notice=${encodeURIComponent(problem)}` : next;
  return NextResponse.redirect(new URL(target, url.origin));
}
