"use client";

import Link from "next/link";
import { useActionState, useSyncExternalStore } from "react";
import { KeyRound, Lock, User } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Field, FormError, SubmitButton } from "@/components/auth/fields";
import { recoverWithCode } from "../actions";
import { keepOnError } from "@/lib/forms";

const onHash = (change: () => void) => {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
};
const codeInLink = () => window.location.hash.slice(1).replace(/[^0-9a-f]/gi, "").toUpperCase();

export function RecoverForm() {
  const [state, action] = useActionState(recoverWithCode, undefined);
  const code = useSyncExternalStore(onHash, codeInLink, () => "");
  const toLogin = <Link href="/login" className="font-medium text-[#12392B] hover:underline">{state?.done ? "Log in" : "Back to log in"}</Link>;
  if (state?.done) {
    return (
      <AuthShell title="Password changed" subtitle="Log in as before, with the new password. Every other device is signed out." footer={toLogin}>
        <p role="status" className="text-[12.5px] text-muted-foreground">Keep the password to yourself. Your centre never needs it.</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" subtitle="Use the link you got in Telegram. It works once, for 15 minutes." footer={toLogin}>
      <FormError message={state?.error} />
      <form action={action} onReset={keepOnError(state)} className="space-y-3.5">
        <Field key={code} label="Code from the link" name="code" icon={KeyRound} defaultValue={code || state?.code} autoComplete="off" placeholder="From the Telegram message" required />
        <Field label="Your login, or the phone number you log in with" name="phone" icon={User} defaultValue={state?.phone} autoComplete="username" placeholder="jamy-xxxxxx / +998 90 123 45 67" required />
        <Field label="New password" name="password" type="password" icon={Lock} autoComplete="new-password" placeholder="••••••••" required />
        <Field label="Confirm" name="confirm" type="password" icon={Lock} autoComplete="new-password" placeholder="••••••••" required />
        <SubmitButton pending="Saving…">Save password</SubmitButton>
      </form>
    </AuthShell>
  );
}
