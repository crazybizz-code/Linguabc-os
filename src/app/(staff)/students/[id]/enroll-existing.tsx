"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Loader2, UserPlus } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, buttonSecondary, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { enrollExisting } from "../../actions";
import { useT } from "@/i18n/client";
import { monthlyAmount, parseDiscount, parseFee } from "@/lib/fees";
import type { GroupOption } from "../add-student";
import { keepOnError } from "@/lib/forms";

/** Owner or admin: add this student (often a lead) to a group. The first invoice is created at once. */
export function EnrollExisting({ studentId, student, groups, today }: { studentId: string; student: string; groups: GroupOption[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const t = useT();
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }} className={`${buttonSecondary} h-9 text-[12.5px]`}>
        <UserPlus className="h-4 w-4" /> {t("Add to group")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Add to group")} description={student} width="max-w-[480px]">
        <Form key={key} studentId={studentId} groups={groups} today={today} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function Form({ studentId, groups, today, onClose }: { studentId: string; groups: GroupOption[]; today: string; onClose: () => void }) {
  const [state, action] = useActionState(enrollExisting, undefined);
  const [groupId, setGroupId] = useState("");
  const [fee, setFee] = useState("");
  const [discount, setDiscount] = useState("0");
  // Kept at submit time: after saving, the group drops out of the list (the student is in it now).
  const [sent, setSent] = useState<{ name: string; amount: number }>();
  const t = useT();
  const group = groups.find((g) => g.id === groupId);
  // Same parsing as the server: an empty fee means the course fee, "0" means free.
  const parsedFee = parseFee(fee);
  const parsedDiscount = parseDiscount(discount);
  const valid = parsedFee !== "invalid" && parsedDiscount !== "invalid";
  const monthly = valid ? monthlyAmount(parsedFee ?? group?.fee ?? 0, parsedDiscount) : null;

  if (state?.ok && sent) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-6 w-6 text-[#3F6B4A]" strokeWidth={2.2} /></div>
        <p className="mt-4 text-[14px] font-medium">{t("Added to {group}. The first invoice of {amount} was created.", { group: sent.name, amount: formatUZS(sent.amount) })}</p>
        <div className="mt-5"><button type="button" onClick={onClose} className={buttonPrimary}>{t("Done")}</button></div>
      </div>
    );
  }
  if (!groups.length && !state?.ok) {
    return <p className="rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] text-[#9A5B1E]">{t("There is no active group this student can join. Create a group first.")}</p>;
  }
  return (
    <form action={action} onReset={keepOnError(state)} onSubmit={() => group && monthly != null && setSent({ name: group.name, amount: monthly })} className="space-y-4">
      <FormError message={state?.error ? t(state.error) : undefined} />
      <input type="hidden" name="student_id" value={studentId} />
      <FieldLabel label={t("Group")}>
        <select name="group_id" value={groupId} onChange={(e) => setGroupId(e.target.value)} required className={inputClass}>
          <option value="">{t("Choose a group")}</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id} disabled={g.seatsLeft === 0}>
              {g.name} · {g.courseName}{g.seatsLeft === 0 ? ` · ${t("full")}` : g.seatsLeft != null ? ` · ${t("{n} seats left", { n: g.seatsLeft })}` : ""}
            </option>
          ))}
        </select>
      </FieldLabel>
      <div className="grid grid-cols-3 gap-3">
        <FieldLabel label={t("Monthly fee (UZS)")} hint={group ? t("Course default {amount}", { amount: formatUZS(group.fee) }) : undefined}>
          <input name="monthly_fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={group ? group.fee.toLocaleString("en-US") : "0"} disabled={!group} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Discount %")}>
          <input name="discount_percent" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} disabled={!group} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Due day")} hint={t("Day of month")}>
          <input name="due_day" type="number" min={1} max={28} defaultValue={5} disabled={!group} className={inputClass} />
        </FieldLabel>
      </div>
      <FieldLabel label={t("Start date")}>
        <input name="start_date" type="date" defaultValue={today} disabled={!group} className={inputClass} />
      </FieldLabel>
      {group && <p className="text-[12.5px] text-[#3B4A42]">{t("Monthly invoice:")} <span className="font-semibold">{monthly != null ? formatUZS(monthly) : "—"}</span></p>}
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Cancel")}</button>
        <Save disabled={!group} />
      </div>
    </form>
  );
}

function Save({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  const t = useT();
  return <button type="submit" disabled={pending || disabled} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Add to group")}</button>;
}
