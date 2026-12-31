"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Loader2, Printer, Undo2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, buttonSecondary, cn, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { refundPayment } from "../actions";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

export type RefundablePayment = { id: string; receiptNo: string; date: string; refundable: number };

/** Owner only. Gives money back on one payment; the original payment stays in the ledger. */
export function RefundPayment({ payments, student, compact }: { payments: RefundablePayment[]; student: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const t = useT();
  if (!payments.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => { setKey((k) => k + 1); setOpen(true); }}
        className={compact
          ? "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] border border-border/80 bg-[#FCF8F4] px-2.5 text-[11.5px] font-medium text-[#17211D] hover:bg-white"
          : buttonSecondary}
      >
        <Undo2 className="h-3.5 w-3.5" /> {t("Refund")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Refund a payment")} description={student} width="max-w-[480px]">
        <Form key={key} payments={payments} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function Form({ payments, onClose }: { payments: RefundablePayment[]; onClose: () => void }) {
  const [state, action] = useActionState(refundPayment, undefined);
  const [chosen, setChosen] = useState(payments[0].id);
  const t = useT();
  const payment = payments.find((p) => p.id === chosen) ?? payments[0];
  if (state?.ok) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
        <p className="mt-4 text-[15px] font-semibold">{t("Refund recorded")}</p>
        <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Receipt")} <span className="font-mono font-medium text-[#17211D]">{state.link}</span></p>
        <div className="mt-5 flex gap-2">
          <Link href={`/payments/receipt/${state.id}`} target="_blank" className={buttonSecondary}><Printer className="h-4 w-4" /> {t("Print receipt")}</Link>
          <button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button>
        </div>
      </div>
    );
  }
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error, state.errorVars) : undefined} />
      <input type="hidden" name="payment_id" value={payment.id} />
      {payments.length > 1 && (
        <div>
          <span className="mb-1.5 block text-[11.5px] font-medium text-[#3B4A42]">{t("Payment")}</span>
          <div className="space-y-1.5">
            {payments.map((p) => (
              <button key={p.id} type="button" onClick={() => setChosen(p.id)}
                className={cn("flex w-full items-center justify-between rounded-[9px] border px-3 py-2 text-left text-[12.5px]",
                  p.id === payment.id ? "border-[#12392B] bg-[#EEF3EE]" : "border-border/80 hover:bg-white")}>
                <span><span className="font-mono">{p.receiptNo}</span> · {p.date}</span>
                <span className="text-muted-foreground">{t("Up to {amount}", { amount: formatUZS(p.refundable) })}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <FieldLabel label={t("Amount to refund (UZS)")} hint={t("Up to {amount}", { amount: formatUZS(payment.refundable) })}>
        <input key={payment.id} name="amount" inputMode="numeric" autoFocus defaultValue={payment.refundable.toLocaleString("en-US")} className={inputClass} />
      </FieldLabel>
      <FieldLabel label={t("Reason")} hint={t("Shown on the refund receipt and in the student's history")}>
        <input name="reason" required minLength={3} placeholder={t("e.g. typed 600,000 instead of 60,000")} className={inputClass} />
      </FieldLabel>
      <p className="rounded-[10px] bg-[#F5ECE8] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
        {t("The original payment stays in the records. The refund is added as a new line with its own receipt, and the amount goes back onto what the family owes.")}
      </p>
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
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Refund")}</button>;
}
