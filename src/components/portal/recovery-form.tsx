"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { Field, FormError, SubmitButton } from "@/components/auth/fields";
import { connectRecovery } from "@/app/(portal)/actions";
import { keepOnError } from "@/lib/forms";

/** The student connects the Telegram that gets the link when they forget their password. */
export function RecoveryForm({ again }: { again: boolean }) {
  const [state, action] = useActionState(connectRecovery, undefined);
  if (state?.link) {
    return (
      <div className="mt-3 space-y-2">
        <a href={state.link} target="_blank" rel="noreferrer" className="flex h-11 w-full items-center justify-center rounded-[11px] bg-[#12392B] text-[13px] font-medium text-[#FAF5EF] hover:bg-[#0D3024]">Open Telegram and press Start</a>
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">Works once, for 10 minutes. Don&apos;t send this link to anybody: whoever opens it gets your password links. Then reload this page to check.</p>
      </div>
    );
  }
  return (
    <form action={action} onReset={keepOnError(state)} className="mt-3 space-y-3">
      <FormError message={state?.error} />
      <Field label="Your current password" name="password" type="password" icon={Lock} autoComplete="current-password" required />
      <SubmitButton pending="Checking…">{again ? "Connect another Telegram" : "Connect Telegram"}</SubmitButton>
    </form>
  );
}
