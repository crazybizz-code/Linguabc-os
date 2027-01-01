import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { LanguageLinks } from "@/components/auth/language-links";
import { signOut } from "@/app/(auth)/actions";
import { translator } from "@/i18n";
import { LATER } from "@/lib/auth/busy";
import { FIRST_PASSWORD, type LoginState } from "@/lib/auth/first-password";
import { langOf, loginFromCookie, PORTAL_COOKIE } from "@/lib/auth/portals";
import { createClient } from "@/lib/supabase/server";
import { FirstPasswordForm } from "./first-password-form";

export const metadata = { title: "Choose your password", robots: { index: false } };

/** A student with a temporary password (0115) sees this page and nothing else. */
export default async function FirstPasswordPage({ searchParams }: PageProps<"/first-password">) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const jar = await cookies();
  if (!user) redirect(loginFromCookie(jar.get(PORTAL_COOKIE)?.value));
  const state = (await supabase.rpc("my_login_state")).data as LoginState | null;
  if (!state?.must_change) redirect("/");
  const lang = langOf((await searchParams).lang, langOf(jar.get(PORTAL_COOKIE)?.value.split(".")[1])), t = translator(lang);
  const words = ["New password", "Repeat the password", "Saving…", "Save and continue", "At least 8 characters. Don't use your name or birthday.", "Use at least 8 characters for your password.", "Passwords do not match.", LATER,
    "Your login can't be your password.", "This is the temporary password. Choose another one.", "This password is too easy to guess. Choose another one.", "We couldn't save this password. Try another one.",
    "This temporary password has run out. Ask your centre for a new one.", "This isn't available right now. Ask your centre.", "Something went wrong. Wait a minute and try again.", "Something went wrong. Ask your centre for a new temporary password."];
  return (
    <AuthShell
      lang={lang}
      brand="Jamy Learn"
      eyebrow={t("Students and parents")}
      title={t(state.expired ? "The temporary password has run out" : "Choose your own password")}
      subtitle={t(state.expired ? "Ask your centre for a new one." : "The password from your centre works only once. From now on you log in with your login and your own password.")}
      top={<LanguageLinks path={FIRST_PASSWORD} lang={lang} next="/" label={t("Language")} />}
      aside={{ eyebrow: t("Students and parents"), title: t("Every lesson counts."), text: t("Students see what to do next. Parents see how it is going."), points: [] }}
      footer={<form action={signOut}><input type="hidden" name="portal" value="learn" /><input type="hidden" name="lang" value={lang} /><button className="min-h-11 font-medium text-[#12392B] hover:underline">{t("Use another account")}</button></form>}
    >
      <p className="mb-4 text-[12.5px] text-muted-foreground">{t("Your login")}: <span className="font-mono text-[14px] font-medium text-[#17211D]">{state.login}</span></p>
      {!state.expired && <FirstPasswordForm login={state.login} labels={Object.fromEntries(words.map((w) => [w, t(w)]))} />}
    </AuthShell>
  );
}
