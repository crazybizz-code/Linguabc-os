"use client";

import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { saveDiscountRule } from "../actions";
import { useT } from "@/i18n/client";

export const RULE_REASONS = [
  ["sibling", "A brother or sister joined"],
  ["scholarship", "Scholarship"],
  ["loyalty", "Loyalty"],
  ["price_change", "Price change"],
  ["other", "Other"],
] as const;

type Rule = { id: string; name: string; percent: number; reason: string; active: boolean };

/** Owner: add or edit a named discount staff can pick when changing a fee. */
export function DiscountRuleForm({ rule }: { rule?: Rule }) {
  const t = useT();
  return (
    <FormDialog subtle={!!rule} trigger={rule ? t("Edit") : t("Add a discount")} title={rule ? t("Edit discount") : t("Add a discount")}
      description={t("Staff pick this in \"Change fee or discount\" on a student's page. Changing a rule here does not change discounts already given.")}
      submitLabel={t("Save")} action={saveDiscountRule}>
      {rule && <input type="hidden" name="rule_id" value={rule.id} />}
      <FieldLabel label={t("Name")}><input name="name" required minLength={2} maxLength={60} defaultValue={rule?.name} placeholder={t("e.g. Second child")} className={inputClass} /></FieldLabel>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldLabel label={t("Discount %")}><input name="percent" required inputMode="decimal" defaultValue={rule?.percent} placeholder="10" className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Reason")}>
          <select name="reason" defaultValue={rule?.reason ?? "sibling"} className={inputClass}>
            {RULE_REASONS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
          </select>
        </FieldLabel>
      </div>
      {rule && (
        <FieldLabel label={t("Shown to staff")}>
          <select name="active" defaultValue={rule.active ? "on" : "off"} className={inputClass}>
            <option value="on">{t("Yes")}</option><option value="off">{t("No, hidden")}</option>
          </select>
        </FieldLabel>
      )}
    </FormDialog>
  );
}
