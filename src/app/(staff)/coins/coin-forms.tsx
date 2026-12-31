"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { decidePrize, giveCoins, reverseCoins, saveCoinRules, saveShopItem, type ActionState } from "../actions";
import { RULE_FIELDS, ruleMax, type CoinRules } from "@/lib/coins";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

export function CoinRulesForm({ enabled, rules, primary }: { enabled: boolean; rules: CoinRules; primary?: boolean }) {
  const t = useT();
  return (
    <FormDialog subtle={!primary} trigger={enabled ? t("Coin rules") : t("Switch coins on")} title={t("Coin rules")}
      description={t("Coins are given automatically for these events. Set an amount to 0 to stop giving coins for it. Changes count from now on.")}
      submitLabel={t("Save")} action={saveCoinRules}>
      <label className="flex items-center gap-2 text-[13px] font-medium">
        <input type="checkbox" name="enabled" defaultChecked={enabled || !!primary} /> {t("Coins are on for this centre")}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {RULE_FIELDS.map((f) => (
          <FieldLabel key={f.key} label={t(f.label)}>
            <input name={f.key} type="number" min={0} max={ruleMax(f.key)} required defaultValue={rules[f.key]} className={inputClass} />
          </FieldLabel>
        ))}
        <FieldLabel label={t("Group ranking")}>
          <select name="ranking" defaultValue={rules.ranking} className={inputClass}>
            <option value="group">{t("Students see the ranking of their own group")}</option>
            <option value="off">{t("Only staff see rankings")}</option>
          </select>
        </FieldLabel>
      </div>
    </FormDialog>
  );
}

export function GiveCoins({ studentId, name }: { studentId: string; name: string }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Give coins")} title={t("Coins for {name}", { name })}
      description={t("Use a minus sign to take coins away. The student and their parents see the reason, and every change is kept.")}
      submitLabel={t("Give")} action={giveCoins}>
      <input type="hidden" name="student_id" value={studentId} />
      <FieldLabel label={t("Coins")}><input name="amount" required inputMode="numeric" placeholder="10" className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Reason")}><input name="note" required minLength={10} maxLength={300} placeholder={t("e.g. best speaking answer today")} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

export function ShopItemForm({ item, feeCap }: { item?: { id: string; name: string; description: string | null; price: number; stock: number | null; active: boolean; fee_percent: number | null }; feeCap: number }) {
  const t = useT();
  return (
    <FormDialog subtle={!!item} trigger={item ? t("Edit") : t("Add a prize")} title={item ? t("Edit prize") : t("Add a prize")}
      description={t("Students spend coins on prizes you list here. You approve each request before handing the prize over.")}
      submitLabel={t("Save")} action={saveShopItem}>
      {item && <input type="hidden" name="item_id" value={item.id} />}
      <FieldLabel label={t("Prize")}><input name="name" required minLength={2} maxLength={80} defaultValue={item?.name} placeholder={t("e.g. a free extra mock")} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Description (optional)")}><input name="description" maxLength={300} defaultValue={item?.description ?? ""} className={inputClass} /></FieldLabel>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldLabel label={t("Price in coins")}><input name="price" type="number" min={1} max={100000} required defaultValue={item?.price} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("In stock (empty = unlimited)")}><input name="stock" type="number" min={0} defaultValue={item?.stock ?? ""} className={inputClass} /></FieldLabel>
      </div>
      {feeCap > 0 && (
        <FieldLabel label={t("Fee discount % (optional, up to {n})", { n: feeCap })}>
          <input name="fee_percent" type="number" min={1} max={feeCap} defaultValue={item?.fee_percent ?? ""} className={inputClass} />
          <span className="mt-1 block text-[11.5px] text-muted-foreground">{t("When you hand it over, this share of the student's newest unpaid invoice is taken off as a credit.")}</span>
        </FieldLabel>
      )}
      {item && (
        <FieldLabel label={t("Shown to students")}>
          <select name="active" defaultValue={item.active ? "on" : "off"} className={inputClass}>
            <option value="on">{t("Yes")}</option><option value="off">{t("No, hidden")}</option>
          </select>
        </FieldLabel>
      )}
    </FormDialog>
  );
}

/** Approve hands the prize over; reject returns the coins and the stock. */
export function DecidePrize({ id, label }: { id: string; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [state, run] = useActionState(decidePrize, undefined as ActionState);
  return (
    <div className="flex gap-2">
      <form action={run} onReset={keepOnError(state)}>
        <input type="hidden" name="redemption_id" value={id} /><input type="hidden" name="approve" value="yes" />
        <Submit label={t("Hand over")} small />
      </form>
      <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-[9px] border border-border/80 px-3 text-[12px] font-medium hover:bg-white">{t("Reject")}</button>
      {state?.error && !open && <span className="text-[11.5px] text-[#B4483D]">{t(state.error)}</span>}
      <Dialog open={open && !state?.ok} onClose={() => setOpen(false)} title={t("Reject this request?")} description={label}>
        <form action={run} onReset={keepOnError(state)} className="space-y-4">
          <input type="hidden" name="redemption_id" value={id} /><input type="hidden" name="approve" value="no" />
          <FieldLabel label={t("Reason")}><input name="note" required minLength={3} maxLength={300} autoFocus className={inputClass} /></FieldLabel>
          <p className="text-[12px] text-muted-foreground">{t("The coins go back to the student.")}</p>
          {state?.error && <p className="text-[12.5px] text-[#B4483D]">{t(state.error)}</p>}
          <Submit label={t("Reject")} />
        </form>
      </Dialog>
    </div>
  );
}

export function ReverseCoins({ id, label }: { id: string; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [state, run] = useActionState(reverseCoins, undefined as ActionState);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="max-lg:min-h-9 text-[11.5px] font-medium text-[#B4483D] hover:underline">{t("Correct")}</button>
      <Dialog open={open && !state?.ok} onClose={() => setOpen(false)} title={t("Take these coins back?")} description={label}>
        <form action={run} onReset={keepOnError(state)} className="space-y-4">
          <input type="hidden" name="entry_id" value={id} />
          <FieldLabel label={t("Reason")}><input name="note" required minLength={10} maxLength={300} autoFocus className={inputClass} /></FieldLabel>
          {state?.error && <p className="text-[12.5px] text-[#B4483D]">{t(state.error)}</p>}
          <Submit label={t("Take back")} />
        </form>
      </Dialog>
    </>
  );
}

function Submit({ label, small }: { label: string; small?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={small ? "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#12392B] px-3 text-[12px] font-medium text-[#FAF5EF] disabled:opacity-50" : buttonPrimary}>
    {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{label}</button>;
}
