"use client";

import Link from "next/link";
import { useActionState, useSyncExternalStore } from "react";
import { KeyRound, Lock, Phone } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Field, FormError, SubmitButton } from "@/components/auth/fields";
import { recoverWithCode } from "../actions";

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
      <AuthShell title="Password changed" subtitle="Log in with your phone number and the new password. Other devices are signed out within an hour." footer={toLogin}>
        <p role="status" className="text-[12.5px] text-muted-foreground">Keep the password to yourself. Your centre never needs it.</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" subtitle="Use the link your centre gave you. It works once, for one hour." footer={toLogin}>
      <FormError message={state?.error} />
      <form action={action} className="space-y-3.5">
        <Field key={code} label="Code from the link" name="code" icon={KeyRound} defaultValue={code || state?.code} autoComplete="off" placeholder="0000000000000000" required />
        <Field label="Phone number you log in with" name="phone" type="tel" icon={Phone} defaultValue={state?.phone} autoComplete="tel" placeholder="+998 90 123 45 67" required />
        <Field label="New password" name="password" type="password" icon={Lock} autoComplete="new-password" placeholder="••••••••" required />
        <Field label="Confirm" name="confirm" type="password" icon={Lock} autoComplete="new-password" placeholder="••••••••" required />
        <SubmitButton pending="Saving…">Save password</SubmitButton>
      </form>
    </AuthShell>
  );
}
