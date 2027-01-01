"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { Field, FormError, SubmitButton } from "@/components/auth/fields";
import { keepOnError } from "@/lib/forms";
import { chooseFirstPassword } from "../actions";

export function FirstPasswordForm({ login, labels }: { login: string; labels: Record<string, string> }) {
  const t = (s: string) => labels[s] ?? s;
  const [state, action] = useActionState(chooseFirstPassword, undefined);
  return (
    <>
      <FormError message={state?.error && t(state.error)} />
      <form action={action} onReset={keepOnError(state)} className="space-y-3.5">
        {/* so that the phone saves the new password under this login */}
        <input type="text" name="username" autoComplete="username" value={login} readOnly hidden />
        <Field label={t("New password")} name="password" type="password" icon={Lock} autoComplete="new-password" autoFocus minLength={8} placeholder="••••••••" required hint={t("At least 8 characters. Don't use your name or birthday.")} />
        <Field label={t("Repeat the password")} name="confirm" type="password" icon={Lock} autoComplete="new-password" placeholder="••••••••" required />
        <SubmitButton pending={t("Saving…")}>{t("Save and continue")}</SubmitButton>
      </form>
    </>
  );
}
