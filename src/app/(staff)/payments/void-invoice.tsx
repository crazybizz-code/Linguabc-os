"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Ban, Check, Loader2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { voidInvoice } from "../actions";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

/** Owner or admin. Cancels an invoice that should not exist (nothing may be left paid on it). */
export function VoidInvoice({ invoiceId, student, period, amount }: { invoiceId: string; student: string; period: string; amount: number }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const t = useT();
  return (
    <>
      <button
        type="button"
        onClick={() => { setKey((k) => k + 1); setOpen(true); }}
        title={t("Cancel this invoice")}
        className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-[11.5px] font-medium text-[#8A4B3F] hover:bg-[#F5ECE8]"
      >
        <Ban className="h-3.5 w-3.5" /> {t("Void invoice")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Cancel invoice")} description={`${student} · ${period} · ${formatUZS(amount)}`} width="max-w-[460px]">
        <Form key={key} invoiceId={invoiceId} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function Form({ invoiceId, onClose }: { invoiceId: string; onClose: () => void }) {
  const [state, action] = useActionState(voidInvoice, undefined);
  const t = useT();
  if (state?.ok) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
        <p className="mt-4 text-[15px] font-semibold">{t("Invoice cancelled")}</p>
        <div className="mt-5"><button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button></div>
      </div>
    );
  }
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error) : undefined} />
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <FieldLabel label={t("Reason")} hint={t("Kept with the invoice and shown in the student's history")}>
        <input name="reason" required minLength={3} autoFocus placeholder={t("e.g. student left before the month started")} className={inputClass} />
      </FieldLabel>
      <p className="rounded-[10px] bg-[#F5ECE8] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
        {t("A cancelled invoice is no longer owed and gets no reminders. It stays in the records as cancelled. If anything was paid on it, refund that first.")}
      </p>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Keep invoice")}</button>
        <Save />
      </div>
    </form>
  );
}

function Save() {
  const { pending } = useFormStatus();
  const t = useT();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Cancel invoice")}</button>;
}
