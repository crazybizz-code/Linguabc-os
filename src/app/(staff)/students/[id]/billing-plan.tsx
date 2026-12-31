"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Loader2, Repeat } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { setBillingPlan, type ActionState } from "../../actions";
import { MODE_LABEL, type BillingMode } from "@/lib/billing";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

type Plan = { mode: BillingMode; monthlyFee: number; price: number | null; lessons: number | null; instalments: number | null };

/** Owner or admin: move an enrolment between monthly, a lesson package and a whole-course price. */
export function BillingPlan({ enrollmentId, group, plan, today }: { enrollmentId: string; group: string; plan: Plan; today: string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const router = useRouter();
  const t = useT();
  const close = () => { setOpen(false); router.refresh(); };
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }}
        className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#12392B] hover:underline">
        <Repeat className="h-3.5 w-3.5" /> {t("Change billing plan")}
      </button>
      <Dialog open={open} onClose={close} title={t("Billing plan")} description={group} width="max-w-[500px]">
        <Form key={key} enrollmentId={enrollmentId} plan={plan} today={today} onClose={close} />
      </Dialog>
    </>
  );
}

function Form({ enrollmentId, plan, today, onClose }: { enrollmentId: string; plan: Plan; today: string; onClose: () => void }) {
  const t = useT();
  const [state, run] = useActionState(setBillingPlan, undefined as ActionState);
  const [mode, setMode] = useState<BillingMode>(plan.mode === "monthly" ? "package" : plan.mode);
  if (state?.ok) {
    return (
      <div className="space-y-4">
        <p className="text-[13px]">{t("The plan is changed.")}</p>
        {!!state.count && <p className="rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] text-[#9A5B1E]">{t("{n} invoice(s) with money on them were kept. Refund or credit them if the new plan replaces them.", { n: state.count })}</p>}
        <button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button>
      </div>
    );
  }
  const modes = (Object.keys(MODE_LABEL) as BillingMode[]).filter((m) => !(m === "monthly" && plan.mode === "monthly"));
  return (
    <form action={run} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error) : undefined} />
      <input type="hidden" name="enrollment_id" value={enrollmentId} />
      <p className="text-[12.5px] text-muted-foreground">{t("Now: {plan}", { plan: describe(plan, t) })}</p>
      <div className="grid grid-cols-3 gap-2">
        {modes.map((m) => (
          <label key={m} className={`cursor-pointer rounded-[10px] border px-3 py-2.5 text-center text-[12.5px] font-medium ${mode === m ? "border-[#12392B] bg-[#12392B] text-[#FAF5EF]" : "border-border/80 hover:bg-white"}`}>
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />{t(MODE_LABEL[m])}
          </label>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {mode === "package" && <FieldLabel label={t("Lessons in a package")}><input name="lessons" required inputMode="numeric" defaultValue={plan.lessons ?? 12} className={inputClass} /></FieldLabel>}
        {mode === "course" && <FieldLabel label={t("Split into payments")}>
          <select name="instalments" defaultValue={plan.instalments ?? 1} className={inputClass}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? t("One payment") : t("{n} monthly payments", { n })}</option>)}
          </select>
        </FieldLabel>}
        <FieldLabel label={mode === "package" ? t("Package price (UZS)") : mode === "course" ? t("Course price (UZS)") : t("Monthly fee (UZS)")}>
          <input name="price" required inputMode="numeric" defaultValue={mode === "monthly" ? plan.monthlyFee : plan.price ?? ""} placeholder="1 200 000" className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Starts on")}><input type="date" name="start" required min={`${today.slice(0, 7)}-01`} defaultValue={today} className={inputClass} /></FieldLabel>
      </div>
      <FieldLabel label={t("Reason")}><input name="reason" required minLength={3} maxLength={300} placeholder={t("e.g. parent prefers to pay per package")} className={inputClass} /></FieldLabel>
      <ul className="list-disc space-y-1 pl-5 text-[12px] text-muted-foreground">
        {mode === "package" && <li>{t("The first package is invoiced now. The next one is invoiced automatically when the student is close to the end of the current one.")}</li>}
        {mode === "course" && <li>{t("All payments are invoiced now, one per month from the start month.")}</li>}
        {mode === "monthly" && <li>{t("Monthly invoices start again; this month is billed unless it already has a monthly invoice.")}</li>}
        <li>{t("Unpaid invoices from the start month on are voided with this reason. Invoices with money on them are kept, so you can refund or credit them.")}</li>
        <li>{t("The student's discount applies to the new price.")}</li>
      </ul>
      <Submit />
    </form>
  );
}

function describe(p: Plan, t: (k: string, v?: Record<string, string | number>) => string) {
  if (p.mode === "package") return t("{lessons} lessons for {price}", { lessons: p.lessons ?? 0, price: formatUZS(p.price) });
  if (p.mode === "course") return t("course {price} in {n} payment(s)", { price: formatUZS(p.price), n: p.instalments ?? 1 });
  return t("monthly {price}", { price: formatUZS(p.monthlyFee) });
}

function Submit() {
  const { pending } = useFormStatus();
  const t = useT();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("Change plan")}</button>;
}
