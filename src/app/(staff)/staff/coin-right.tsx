"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { setCoinAdjuster, type ActionState } from "../actions";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

/**
 * Owner only: allow an academic manager to give or take coins by hand, or
 * stop it (founder decision, migration 0079 C1). Both need a reason and are
 * written to the audit log; the database re-checks that the caller is the owner.
 */
export function CoinRight({ membershipId, name, allowed }: { membershipId: string; name: string; allowed: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [state, run] = useActionState(setCoinAdjuster, undefined as ActionState);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={allowed ? "text-[11.5px] font-medium text-[#B4483D] hover:underline" : "text-[11.5px] font-medium text-[#12392B] hover:underline"}>
        {allowed ? t("Stop manual coins") : t("Allow manual coins")}
      </button>
      <Dialog open={open && !state?.ok} onClose={() => setOpen(false)}
        title={allowed ? t("Stop {name} adjusting coins?", { name }) : t("Allow {name} to adjust coins?", { name })}
        description={t("Coins come automatically. An allowed academic manager can also give or take coins by hand, always with a reason. Every change is kept.")}>
        <form action={run} onReset={keepOnError(state)} className="space-y-4">
          <input type="hidden" name="membership_id" value={membershipId} />
          <input type="hidden" name="allowed" value={allowed ? "0" : "1"} />
          <FieldLabel label={t("Reason")}><input name="reason" required minLength={10} maxLength={300} autoFocus className={inputClass} /></FieldLabel>
          {state?.error && <p className="text-[12.5px] text-[#B4483D]">{t(state.error)}</p>}
          <Submit label={allowed ? t("Stop") : t("Allow")} />
        </form>
      </Dialog>
    </>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{label}</button>;
}
