"use client";

import { startTransition, useActionState, useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { buttonPrimary, buttonSecondary } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { saveLeadForm } from "./actions";

const LINKS = [
  { label: "For Instagram", query: "?s=instagram" },
  { label: "For Telegram", query: "?s=telegram" },
  { label: "For your website", query: "" },
] as const;

/** The centre's public form at /c/<slug> (0089): on or off, with or without the test, and its addresses. */
export function LeadLink({ url, enabled, withTest }: { url: string; enabled: boolean; withTest: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveLeadForm, undefined);
  const [on, setOn] = useState(enabled);
  const [test, setTest] = useState(withTest);
  const [copied, setCopied] = useState<string | null>(null);
  const t = useT();
  const copy = async (address: string) => {
    try { await navigator.clipboard.writeText(address); setCopied(address); } catch { setCopied(null); }
  };
  // Not <form action>: React resets the form after an action, which unticks a
  // box that was ticked by hand, and the next Save would turn the link off.
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
  return (
    <>
      <button type="button" className={buttonSecondary} onClick={() => { setOn(enabled); setTest(withTest); setCopied(null); setOpen(true); }}>
        <Link2 className="h-4 w-4" /> {t("Lead link")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Lead link")}
        description={t("One link for Instagram, Telegram or your website. People leave their number and it appears here as a new lead.")}>
        <form onSubmit={save}>
          <FormError message={state?.error ? t(state.error) : undefined} />
          <div className="space-y-4 text-[13px]">
            <Choice name="enabled" checked={on} onChange={setOn} label={t("The link is on")} hint={t("When it is off, the page cannot be opened.")} />
            <Choice name="with_test" checked={test} onChange={setTest} label={t("Add a short English test")}
              hint={t("20 grammar and vocabulary questions, A1 to C1. The result is saved on the lead.")} />
          </div>
          <div className="mt-5 flex items-center justify-end gap-3">
            {state?.ok && on === enabled && test === withTest && <span role="status" className="text-[12.5px] text-[#12392B]">{t("Saved.")}</span>}
            <button type="submit" disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Save")}</button>
          </div>
        </form>
        <div className="mt-5 border-t border-border/60 pt-5">
          {enabled ? (
            <div className="space-y-3">
              {LINKS.map((l) => (
                <div key={l.label} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-medium text-[#3B4A42]">{t(l.label)}</p>
                    <p className="truncate text-[12.5px] text-muted-foreground">{url + l.query}</p>
                  </div>
                  <button type="button" className={buttonSecondary} onClick={() => copy(url + l.query)}>{t(copied === url + l.query ? "Copied" : "Copy")}</button>
                </div>
              ))}
              <a href={url} target="_blank" rel="noreferrer" className="inline-block text-[13px] font-medium text-[#12392B] underline">{t("Open the page")}</a>
            </div>
          ) : <p className="text-[12.5px] text-muted-foreground">{t("Turn the link on and save to get your addresses.")}</p>}
        </div>
      </Dialog>
    </>
  );
}

function Choice({ name, checked, onChange, label, hint }: { name: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#12392B]" />
      <span><span className="block font-medium text-[#17211D]">{label}</span><span className="text-[12px] text-muted-foreground">{hint}</span></span>
    </label>
  );
}
