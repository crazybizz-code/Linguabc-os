"use client";

import { useActionState } from "react";
import { ArrowRight } from "lucide-react";
import { CheckEmail, Field, FormError, SubmitButton } from "@/components/auth/fields";
import { NOTICES } from "@/lib/auth/notices";
import { acceptInviteSignedIn, joinWithInvite, signOut } from "../actions";
import { keepOnError } from "@/lib/forms";

export function JoinForm({ code, defaultName, defaultEmail }: { code: string; defaultName: string; defaultEmail: string }) {
  const [state, action] = useActionState(joinWithInvite, undefined);
  if (state?.sent) return <CheckEmail email={state.sent} text="We sent a link to {email}. Open it to confirm your account and join your centre." />;
  if (state?.gone) return <FormError message={state.error} />;
  return (
    <>
      <FormError message={state?.error} />
      <form action={action} onReset={keepOnError(state)} className="space-y-3.5">
        <input type="hidden" name="code" value={code} />
        <Field label="Your full name" name="full_name" defaultValue={defaultName} autoComplete="name" placeholder="Dilshod Karimov" required />
        <Field label="Phone number" name="phone" type="tel" autoComplete="tel" placeholder="+998 90 123 45 67" required />
        <Field label="Email (optional)" name="email" type="email" defaultValue={defaultEmail} autoComplete="email" placeholder="you@mail.uz" />
        <p className="-mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">You will log in with your phone number and password. Add an email only if you want to reset your password by email.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Password" name="password" type="password" autoComplete="new-password" placeholder="••••••••" required />
          <Field label="Confirm" name="confirm" type="password" autoComplete="new-password" placeholder="••••••••" required />
        </div>
        <SubmitButton pending="Creating your account…">
          Continue <ArrowRight className="h-4 w-4" strokeWidth={2} />
        </SubmitButton>
      </form>
    </>
  );
}

/**
 * Somebody is already signed in: joining puts the invited role on THAT account,
 * for good. So it says whose account it is, and offers to use another one. Once
 * the invitation is known to be dead, there is nothing to press.
 */
export function AcceptSignedIn({ code, account, invited, role, has }: { code: string; account: string; invited: string; role: string; has: boolean }) {
  const [state, action] = useActionState(acceptInviteSignedIn, undefined);
  const other = has || state?.other;   // this account can't take it: only another one can
  if (state?.gone) return <FormError message={state.error} />;
  return (
    <>
      <FormError message={has ? NOTICES.sameRole : state?.error} />
      <p className="mb-3 text-[12px] leading-relaxed text-muted-foreground">
        You are signed in as <span className="break-all font-medium text-[#17211D]">{account}</span>.{" "}
        {other
          ? invited && <>This invitation is for <span className="font-medium text-[#17211D]">{invited}</span>.</>
          : <>Joining adds the role {role}{invited && <> of <span className="font-medium text-[#17211D]">{invited}</span></>} to this account. If it is for somebody else, use another account.</>}
      </p>
      {!other && <form action={action} onReset={keepOnError(state)}>
        <input type="hidden" name="code" value={code} />
        <SubmitButton pending="Joining…">
          Join with my current account <ArrowRight className="h-4 w-4" strokeWidth={2} />
        </SubmitButton>
      </form>}
      <form action={signOut} className="mt-3 text-center">
        <input type="hidden" name="invitation" value={code} />
        {other
          ? <SubmitButton pending="One moment…">Use another account <ArrowRight className="h-4 w-4" strokeWidth={2} /></SubmitButton>
          : <button type="submit" className="text-[12px] font-medium text-[#12392B] hover:underline">Use another account</button>}
      </form>
    </>
  );
}
