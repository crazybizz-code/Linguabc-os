"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Check, DoorOpen, Loader2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { endEnrollment, type LeaveState } from "../../actions";
import { useT } from "@/i18n/client";
import { LEAVE_REASON_LABEL } from "@/lib/leaving";
import { keepOnError } from "@/lib/forms";


/** Owner or admin: the student leaves this group. */
export function EndEnrollment({ enrollmentId, group, today }: { enrollmentId: string; group: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const router = useRouter();
  const t = useT();
  const close = () => { setOpen(false); router.refresh(); };
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }}
        className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#B4483D] hover:underline">
        <DoorOpen className="h-3.5 w-3.5" /> {t("Leaves the group")}
      </button>
      <Dialog open={open} onClose={close} title={t("Leaves the group")} description={group} width="max-w-[480px]">
        <Form key={key} enrollmentId={enrollmentId} today={today} onClose={close} />
      </Dialog>
    </>
  );
}

function Form({ enrollmentId, today, onClose }: { enrollmentId: string; today: string; onClose: () => void }) {
  const [state, action] = useActionState<LeaveState, FormData>(endEnrollment, undefined);
  const [lastDay, setLastDay] = useState(today);
  const [status, setStatus] = useState("dropped");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const t = useT();

  if (state?.ok) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
        <p className="mt-4 text-[14px] font-medium">{state.studentLeft ? t("Done. The student has no other group now.") : t("Done. The student stays in their other group.")}</p>
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">
          {state.voided ? t("{n} unpaid invoice(s) after the last day voided.", { n: state.voided }) : t("No invoice after the last day needed voiding.")}
        </p>
        {!!state.kept?.length && (
          <div className="mt-3 w-full rounded-[11px] bg-[#FBEEDC] px-3 py-2.5 text-left text-[12.5px] text-[#9A5B1E]">
            <p className="font-medium">{t("These invoices have money on them and were kept. Refund or credit them in Payments:")}</p>
            <ul className="mt-1 list-disc pl-4">
              {state.kept.map((k) => <li key={k.invoice_id}>{k.period.slice(0, 7)} · {t("paid {sum}", { sum: formatUZS(k.paid) })}</li>)}
            </ul>
          </div>
        )}
        <div className="mt-5"><button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button></div>
      </div>
    );
  }
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error) : undefined} />
      <input type="hidden" name="enrollment_id" value={enrollmentId} />
      <FieldLabel label={t("Last day")} hint={t("Unpaid invoices for later months are voided. The month of the last day stays owed.")}>
        <input type="date" name="last_day" required value={lastDay} onChange={(e) => setLastDay(e.target.value)} className={inputClass} />
      </FieldLabel>
      <FieldLabel label={t("What is happening?")}>
        <select name="status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
          <option value="dropped">{t("Left the centre")}</option>
          <option value="completed">{t("Finished the course")}</option>
          <option value="paused">{t("Taking a break")}</option>
        </select>
      </FieldLabel>
      {status === "dropped" && (
        <FieldLabel label={t("Why are they leaving?")}>
          <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}>
            <option value="" disabled>{t("Choose a reason")}</option>
            {Object.entries(LEAVE_REASON_LABEL).filter(([v]) => v !== "finished" && v !== "break").map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
          </select>
        </FieldLabel>
      )}
      <FieldLabel label={t("Note")} hint={status === "dropped" && reason === "other" ? t("Needed for Other") : t("Optional")}>
        <input name="note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </FieldLabel>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Cancel")}</button>
        <Save />
      </div>
    </form>
  );
}

function Save() {
  const { pending } = useFormStatus();
  const t = useT();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Confirm leaving")}</button>;
}
