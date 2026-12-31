"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { addPayAdjustment, approvePayroll, setPayRule, setPayrollEnabled, voidPayAdjustment, type ActionState } from "../actions";
import { PAY_KINDS, PAY_KIND_LABEL, STUDENT_COUNTS, STUDENT_COUNT_LABEL, type PayKind, type PayRule } from "@/lib/payroll";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

/** Set a teacher's pay rule from a month on. Earlier months keep the old rule. */
export function SetRule({ memberId, name, rule, firstMonth, members, groups }: {
  memberId?: string; name?: string; rule: PayRule | null; firstMonth: string;
  groups: { id: string; name: string }[];
  /** Staff not yet on the list: shows a picker instead of a fixed person. */
  members?: { id: string; full_name: string }[];
}) {
  const t = useT();
  const [kind, setKind] = useState<PayKind>(rule?.kind ?? "per_lesson");
  const needsRate = kind === "per_lesson" || kind === "per_student";
  return (
    <FormDialog subtle={!members} trigger={members ? t("Add a staff member") : rule ? t("Change rule") : t("Set rule")}
      title={members ? t("Pay a staff member") : t("Pay rule for {name}", { name: name ?? "" })}
      description={t("The rule applies from the month you choose. Earlier months keep the rule they had, and approved months never change.")}
      submitLabel={t("Save")} action={setPayRule}>
      {members ? (
        <FieldLabel label={t("Staff member")}>
          <select name="member_id" required className={inputClass}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          </select>
        </FieldLabel>
      ) : <input type="hidden" name="member_id" value={memberId} />}
      <FieldLabel label={t("Applies to")}>
        <select name="group_id" defaultValue="" className={inputClass}>
          <option value="">{t("All their groups (general rule)")}</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{t("Only {group}", { group: g.name })}</option>)}
        </select>
      </FieldLabel>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label={t("How they are paid")}>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as PayKind)} className={inputClass}>
            {PAY_KINDS.map((k) => <option key={k} value={k}>{t(PAY_KIND_LABEL[k])}</option>)}
          </select>
        </FieldLabel>
        <FieldLabel label={t("From month")}>
          <input type="month" name="starts_on" required min={firstMonth.slice(0, 7)} defaultValue={firstMonth.slice(0, 7)} className={inputClass} />
        </FieldLabel>
      </div>
      {kind !== "none" && (
        <FieldLabel label={kind === "fixed" ? t("Monthly amount (UZS)") : t("Fixed base each month (UZS, optional)")}>
          <input name="base" inputMode="numeric" required={kind === "fixed"} defaultValue={rule?.base || ""} placeholder={kind === "fixed" ? "4 000 000" : "0"} className={inputClass} />
        </FieldLabel>
      )}
      {needsRate && (
        <FieldLabel label={kind === "per_lesson" ? t("Pay per lesson held (UZS)") : t("Pay per student per month (UZS)")}>
          <input name="rate" inputMode="numeric" required defaultValue={rule?.rate ?? ""} placeholder={kind === "per_lesson" ? "60 000" : "150 000"} className={inputClass} />
        </FieldLabel>
      )}
      {kind === "per_student" && (
        <FieldLabel label={t("How students are counted")}>
          <select name="student_count" defaultValue={rule?.student_count ?? "on_first"} className={inputClass}>
            {STUDENT_COUNTS.map((c) => <option key={c} value={c}>{t(STUDENT_COUNT_LABEL[c])}</option>)}
          </select>
        </FieldLabel>
      )}
      {kind === "fee_share" && (
        <FieldLabel label={t("Share of fees paid in their groups (%)")}>
          <input name="percent" inputMode="decimal" required defaultValue={rule?.percent ?? ""} placeholder="40" className={inputClass} />
        </FieldLabel>
      )}
      <p className="text-[12px] text-muted-foreground">
        {kind === "per_lesson" && t("Counts lessons marked as held, paid to the teacher of each lesson.")}
        {kind === "per_student" && t("Counts students in the groups this teacher leads.")}
        {kind === "fee_share" && t("Cash paid that month on invoices of this teacher's groups, minus refunds. Credits do not count.")}
        {kind === "none" && t("Stops pay from this month. Bonuses still count.")}
      </p>
      <FieldLabel label={t("Note (optional)")}><input name="note" maxLength={300} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

/** A bonus (plus) or deduction (minus) for one teacher's month. */
export function AddAdjustment({ memberId, name, month }: { memberId: string; name: string; month: string }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Bonus / deduction")} title={t("Bonus or deduction for {name}", { name })}
      description={t("Use a minus sign for a deduction. It can be removed until the month is approved.")}
      submitLabel={t("Add")} action={addPayAdjustment}>
      <input type="hidden" name="member_id" value={memberId} />
      <input type="hidden" name="month" value={month} />
      <FieldLabel label={t("Amount (UZS)")}><input name="amount" required inputMode="numeric" placeholder="200 000 / -50 000" className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Reason")}><input name="reason" required minLength={3} maxLength={300} placeholder={t("e.g. exam results bonus")} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

export function RemoveAdjustment({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [state, run] = useActionState(voidPayAdjustment, undefined as ActionState);
  const t = useT();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="max-lg:min-h-9 text-[11.5px] font-medium text-[#B4483D] hover:underline">{t("Remove")}</button>
      <Dialog open={open && !state?.ok} onClose={() => setOpen(false)} title={t("Remove this adjustment?")} description={label}>
        <form action={run} onReset={keepOnError(state)} className="space-y-4">
          <input type="hidden" name="adjustment_id" value={id} />
          <FieldLabel label={t("Reason")}><input name="reason" required minLength={3} maxLength={300} autoFocus placeholder={t("e.g. added twice")} className={inputClass} /></FieldLabel>
          {state?.error && <p className="text-[12.5px] text-[#B4483D]">{t(state.error)}</p>}
          <Submit label={t("Remove")} />
        </form>
      </Dialog>
    </>
  );
}

export function ApproveMonth({ month, monthLabel, total, count, early }: { month: string; monthLabel: string; total: string; count: number; early: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, run] = useActionState(approvePayroll, undefined as ActionState);
  const t = useT();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonPrimary}>{t("Approve {month}", { month: monthLabel })}</button>
      <Dialog open={open && !state?.ok} onClose={() => setOpen(false)} title={t("Approve payroll for {month}?", { month: monthLabel })}
        description={t("{n} payslips, {total} in all.", { n: count, total })}>
        <form action={run} onReset={keepOnError(state)} className="space-y-4">
          <input type="hidden" name="month" value={month} />
          <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-muted-foreground">
            <li>{t("Each payslip is saved and can no longer change. A mistake is fixed with a bonus or deduction next month.")}</li>
            <li>{t("One salary expense per teacher is added to Finance.")}</li>
            <li>{t("Each teacher is told their pay.")}</li>
          </ul>
          {early && <p className="rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] text-[#9A5B1E]">{t("This month has not ended. Lessons and payments after today will not be counted.")}</p>}
          {state?.error && <p className="text-[12.5px] text-[#B4483D]">{t(state.error)}</p>}
          <Submit label={t("Approve")} />
        </form>
      </Dialog>
    </>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />}{label}</button>;
}

export function PayrollSwitch({ on }: { on: boolean }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex items-center gap-3">
      <button type="button" disabled={pending} className={on ? "text-[12px] font-medium text-[#B4483D] hover:underline disabled:opacity-50" : buttonPrimary}
        onClick={() => start(async () => { const r = await setPayrollEnabled(!on); setError(r.error); })}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}{on ? t("Switch payroll off") : t("Switch payroll on")}
      </button>
      {error && <span className="text-[12px] text-[#B4483D]">{t(error)}</span>}
    </span>
  );
}
