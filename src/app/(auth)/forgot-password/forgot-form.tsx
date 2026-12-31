"use client";

import { useActionState } from "react";
import { Mail } from "lucide-react";
import { CheckEmail, Field, FormError, SubmitButton } from "@/components/auth/fields";
import { requestPasswordReset } from "../actions";
import { keepOnError } from "@/lib/forms";

/** `labels`: the page's sentences in its language, by their English text. */
export function ForgotForm({ labels, notice }: { labels: Record<string, string>; notice?: string }) {
  const [state, action] = useActionState(requestPasswordReset, undefined);
  const t = (s: string) => labels[s] ?? s;
  if (state?.sent) return <CheckEmail title={t("Check your inbox")} text={t("We sent a link to {email}. Open it to choose a new password.")} email={state.sent} />;
  return (
    <>
      <FormError message={state?.error ? t(state.error) : notice} />
      <form action={action} onReset={keepOnError(state)} className="space-y-3.5">
        <Field label={t("Email address")} name="email" type="email" icon={Mail} autoFocus autoComplete="email" placeholder="you@example.com" required />
        <SubmitButton pending={t("Sending…")}>{t("Send reset link")}</SubmitButton>
      </form>
      <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">{t(PHONE_ONLY)}</p>
    </>
  );
}

const PHONE_ONLY = "Joined with a phone number and no email? Students: ask your centre's administrator to send you a password link. It comes to the Telegram you connected in your profile. No Telegram connected? Then your centre can't reset it; contact Jamy support.";
