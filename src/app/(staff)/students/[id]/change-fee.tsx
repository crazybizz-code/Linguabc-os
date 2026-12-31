"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Check, Loader2, Pencil } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { changeEnrollmentFee } from "../../actions";
import { useT } from "@/i18n/client";
import { monthlyAmount, parseDiscount, parseFee } from "@/lib/fees";
import { keepOnError } from "@/lib/forms";

const REASONS = [
  ["sibling", "A brother or sister joined"],
  ["scholarship", "Scholarship"],
  ["loyalty", "Loyalty"],
  ["price_change", "Price change"],
  ["correction", "Correction"],
  ["other", "Other"],
] as const;

/** Owner or admin: change the monthly fee or discount of the active enrolment. */
type Preset = { id: string; name: string; percent: number; reason: string };

export function ChangeFee({ enrollmentId, group, fee, discount, presets = [] }: { enrollmentId: string; group: string; fee: number; discount: number; presets?: Preset[] }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const router = useRouter();
  const t = useT();
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }}
        className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#12392B] hover:underline">
        <Pencil className="h-3.5 w-3.5" /> {t("Change fee or discount")}
      </button>
      <Dialog open={open} onClose={() => { setOpen(false); router.refresh(); }} title={t("Change fee or discount")} description={group} width="max-w-[480px]">
        <Form key={key} enrollmentId={enrollmentId} fee={fee} discount={discount} presets={presets} onClose={() => { setOpen(false); router.refresh(); }} />
      </Dialog>
    </>
  );
}

function Form({ enrollmentId, fee, discount, presets, onClose }: { enrollmentId: string; fee: number; discount: number; presets: Preset[]; onClose: () => void }) {
  const [state, action] = useActionState(changeEnrollmentFee, undefined);
  const [feeText, setFeeText] = useState(fee.toLocaleString("en-US"));
  const [discText, setDiscText] = useState(String(discount));
  // Controlled, so a refused save keeps what was typed (React resets form fields after an action).
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [reprice, setReprice] = useState(false);
  const t = useT();
  const f = parseFee(feeText);
  const d = parseDiscount(discText);
  const monthly = f !== "invalid" && f !== null && d !== "invalid" ? monthlyAmount(f, d) : null;

  if (state?.ok) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
        <p className="mt-4 text-[14px] font-medium">{t("Saved. New invoices use {amount} a month.", { amount: monthly != null ? formatUZS(monthly) : "—" })}</p>
        {state.count !== undefined && (
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">
            {state.count === 0 ? t("No issued invoice needed changing.") : t("{n} issued invoice(s) changed to the new amount.", { n: state.count })}
          </p>
        )}
        <div className="mt-5"><button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button></div>
      </div>
    );
  }
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error) : undefined} />
      <input type="hidden" name="enrollment_id" value={enrollmentId} />
      {presets.length > 0 && (
        <FieldLabel label={t("Use a centre discount")}>
          <select defaultValue="" className={inputClass} onChange={(e) => {
            const p = presets.find((x) => x.id === e.target.value);
            if (!p) return;
            setDiscText(String(p.percent)); setReason(p.reason); setNote(p.name);
          }}>
            <option value="">{t("Choose a discount (optional)")}</option>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.percent}%</option>)}
          </select>
        </FieldLabel>
      )}
      <div className="grid grid-cols-2 gap-3">
        <FieldLabel label={t("Monthly fee (UZS)")} hint={t("Now {amount}", { amount: formatUZS(fee) })}>
          <input name="monthly_fee" inputMode="numeric" value={feeText} onChange={(e) => setFeeText(e.target.value)} required className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Discount %")} hint={t("Now {n}%", { n: discount })}>
          <input name="discount_percent" inputMode="decimal" value={discText} onChange={(e) => setDiscText(e.target.value)} className={inputClass} />
        </FieldLabel>
      </div>
      <FieldLabel label={t("Reason")}>
        <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}>
          <option value="" disabled>{t("Choose a reason")}</option>
          {REASONS.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
        </select>
      </FieldLabel>
      <FieldLabel label={t("Note")} hint={t("Needed for a correction or other reason")}>
        <input name="note" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </FieldLabel>
      <label className="flex items-start gap-2 text-[12.5px] text-[#3B4A42]">
        <input type="checkbox" name="reprice_current" checked={reprice} onChange={(e) => setReprice(e.target.checked)} className="mt-0.5 accent-[#12392B]" />
        <span>{t("Also change invoices already issued from this month on (only if nothing is paid on them)")}</span>
      </label>
      <p className="text-[12.5px] text-[#3B4A42]">{t("Monthly invoice:")} <span className="font-semibold">{monthly != null ? formatUZS(monthly) : "—"}</span></p>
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
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Save")}</button>;
}
