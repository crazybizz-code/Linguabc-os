"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Check, Gift, Loader2, Undo2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { creditInvoice, undoCredit } from "../actions";
import { useT } from "@/i18n/client";
import { CREDIT_REASONS } from "@/lib/credits";
import { keepOnError } from "@/lib/forms";


const linkButton = "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-[11.5px] font-medium text-[#12392B] hover:bg-[#EFE6DF]";

function Done({ text, onClose }: { text: string; onClose: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center py-2 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
      <p className="mt-4 text-[15px] font-semibold">{text}</p>
      <div className="mt-5"><button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button></div>
    </div>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {label}</button>;
}

/** Owner or admin. Lowers what is owed on one invoice without cash: cancelled lessons, a promotion, goodwill. */
export function CreditInvoice({ invoiceId, student, period, balance }: { invoiceId: string; student: string; period: string; balance: number }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const router = useRouter();
  const t = useT();
  const close = () => { setOpen(false); router.refresh(); };
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }} title={t("Lower what is owed without cash")} className={linkButton}>
        <Gift className="h-3.5 w-3.5" /> {t("Credit")}
      </button>
      <Dialog open={open} onClose={close} title={t("Give a credit")} description={`${student} · ${period} · ${t("{amount} left", { amount: formatUZS(balance) })}`} width="max-w-[460px]">
        <CreditForm key={key} invoiceId={invoiceId} balance={balance} onClose={close} />
      </Dialog>
    </>
  );
}

function CreditForm({ invoiceId, balance, onClose }: { invoiceId: string; balance: number; onClose: () => void }) {
  const [state, action] = useActionState(creditInvoice, undefined);
  // Controlled, so a refused save keeps what was typed.
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const t = useT();
  if (state?.ok) return <Done text={t("Credit saved")} onClose={onClose} />;
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error, state.errorVars) : undefined} />
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <FieldLabel label={t("Amount (UZS)")} hint={t("At most {amount}", { amount: formatUZS(balance) })}>
        <input name="amount" inputMode="numeric" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
      </FieldLabel>
      <FieldLabel label={t("Reason")}>
        <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}>
          <option value="" disabled>{t("Choose a reason")}</option>
          {CREDIT_REASONS.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
        </select>
      </FieldLabel>
      <FieldLabel label={t("Note")} hint={t("Needed for a correction or other reason. The family can see it.")}>
        <input name="note" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </FieldLabel>
      <p className="rounded-[10px] bg-[#F5ECE8] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
        {t("A credit is not cash: it lowers what is owed on this invoice and does not count as money collected. It can be undone later.")}
      </p>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Cancel")}</button>
        <Submit label={t("Give credit")} />
      </div>
    </form>
  );
}

/** Owner or admin. Undoing adds a reversal row; the amount is owed again. */
export function UndoCredit({ creditId, label }: { creditId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const router = useRouter();
  const t = useT();
  const close = () => { setOpen(false); router.refresh(); };
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }} className={linkButton}>
        <Undo2 className="h-3.5 w-3.5" /> {t("Undo")}
      </button>
      <Dialog open={open} onClose={close} title={t("Undo credit")} description={label} width="max-w-[440px]">
        <UndoForm key={key} creditId={creditId} onClose={close} />
      </Dialog>
    </>
  );
}

function UndoForm({ creditId, onClose }: { creditId: string; onClose: () => void }) {
  const [state, action] = useActionState(undoCredit, undefined);
  const [note, setNote] = useState("");
  const t = useT();
  if (state?.ok) return <Done text={t("Credit undone")} onClose={onClose} />;
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error, state.errorVars) : undefined} />
      <input type="hidden" name="credit_id" value={creditId} />
      <FieldLabel label={t("Why")} hint={t("The amount is owed again")}>
        <input name="note" required minLength={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </FieldLabel>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Cancel")}</button>
        <Submit label={t("Undo credit")} />
      </div>
    </form>
  );
}
