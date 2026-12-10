"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { Check, Copy, Loader2 } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, cn, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { savePaymeSettings, setPaymeEnabled } from "../actions";

type Settings = { merchant_id: string; test_mode: boolean; enabled: boolean; ikpu: string | null; package_code: string | null; vat_percent: number } | null;

/** Owner: connect the centre's own Payme cashier and switch online payments on. */
export function PaymeSettings({ settings, endpoint, serverReady }: { settings: Settings; endpoint: string; serverReady: boolean }) {
  const t = useT();
  const [state, action] = useActionState(savePaymeSettings, undefined);
  const [test, setTest] = useState(settings?.test_mode ?? true);
  const [copied, setCopied] = useState(false);
  if (!serverReady) return <p className="mt-3 text-[12.5px] text-muted-foreground">{t("Online payments are not set up on this server yet.")}</p>;
  return (
    <div className="mt-4 space-y-4">
      <ol className="list-decimal space-y-1.5 pl-5 text-[12.5px] text-[#3B4A42]">
        <li>{t("In your Payme business cabinet, open the cashier and set the endpoint URL to:")}
          <span className="mt-1 flex items-center gap-2">
            <code className="rounded-[8px] bg-[#F5ECE8] px-2 py-1 text-[11.5px]">{endpoint}</code>
            <button type="button" onClick={() => { navigator.clipboard.writeText(endpoint); setCopied(true); }} className="text-muted-foreground hover:text-foreground" aria-label={t("Copy")}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </span>
        </li>
        <li>{t("Add one account field named invoice_id.")}</li>
        <li>{t("Copy the cashier ID and the key (the test key while testing) into the form below.")}</li>
      </ol>
      <form action={action} className="space-y-3">
        <FormError message={state?.error ? t(state.error) : undefined} />
        {state?.ok && <p className="text-[12.5px] text-[#3F6B4A]">{t("Saved.")}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label={t("Cashier ID")}>
            <input name="merchant_id" required defaultValue={settings?.merchant_id ?? ""} autoComplete="off" spellCheck={false} className={inputClass} />
          </FieldLabel>
          <FieldLabel label={t("Key")} hint={settings ? t("Leave empty to keep the saved key") : undefined}>
            <input name="key" type="password" autoComplete="new-password" className={inputClass} placeholder={settings ? "••••••••" : ""} />
          </FieldLabel>
        </div>
        <label className="flex items-center gap-2 text-[12.5px]">
          <input type="checkbox" name="test_mode" checked={test} onChange={(e) => setTest(e.target.checked)} className="accent-[#12392B]" />
          {t("Test mode (Payme sandbox; no real money)")}
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldLabel label={t("IKPU code")} hint={t("17 digits, from your accountant")}>
            <input name="ikpu" inputMode="numeric" defaultValue={settings?.ikpu ?? ""} className={inputClass} />
          </FieldLabel>
          <FieldLabel label={t("Package code")}>
            <input name="package_code" inputMode="numeric" defaultValue={settings?.package_code ?? ""} className={inputClass} />
          </FieldLabel>
          <FieldLabel label={t("VAT")}>
            <select name="vat_percent" defaultValue={String(settings?.vat_percent ?? 0)} className={inputClass}>
              <option value="0">0%</option><option value="12">12%</option>
            </select>
          </FieldLabel>
        </div>
        {!test && <p className="text-[12px] text-muted-foreground">{t("Live payments need the IKPU and package codes, so Payme can issue the fiscal receipt.")}</p>}
        <div className="flex justify-end"><Save /></div>
      </form>
      {settings && <EnabledSwitch on={settings.enabled} live={!settings.test_mode} />}
    </div>
  );
}

function Save() {
  const { pending } = useFormStatus();
  const t = useT();
  return <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Save")}</button>;
}

function EnabledSwitch({ on, live }: { on: boolean; live: boolean }) {
  const t = useT();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
      <div>
        <p className="text-[13px] font-medium">{t("Parents can pay with Payme")}</p>
        <p className="text-[12px] text-muted-foreground">{live ? t("Live: real money goes to your Payme account.") : t("Test mode: only Payme sandbox cards work.")}</p>
      </div>
      <span className="inline-flex items-center gap-2 text-[12.5px]">
        <button type="button" role="switch" aria-checked={value} disabled={pending}
          onClick={() => start(async () => { const r = await setPaymeEnabled(!value); if (r.error) setError(r.error); else { setError(undefined); setValue(!value); } })}
          className={cn("relative h-5 w-9 rounded-full transition-colors", value ? "bg-[#12392B]" : "bg-[#D9CFC7]")}>
          <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all", value ? "left-[18px]" : "left-0.5")} />
        </button>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="font-medium">{value ? t("On") : t("Off")}</span>}
        {error && <span className="text-[11px] text-[#B4483D]">{t(error)}</span>}
      </span>
    </div>
  );
}
