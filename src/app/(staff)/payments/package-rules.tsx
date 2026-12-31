"use client";

import { useState, useTransition } from "react";
import { Loader2, Package } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { COUNTING_LABEL, type PackageCounting } from "@/lib/billing";
import { useT } from "@/i18n/client";
import { setPackageRules } from "../actions";

/** How lesson packages are used up, and when the next one is invoiced. Owner or admin. */
export function PackageRules({ counting, notice }: { counting: PackageCounting; notice: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState<PackageCounting>(counting);
  const [n, setN] = useState(notice);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await setPackageRules(c, n);
    if (r.error) setError(r.error); else { setError(undefined); setOpen(false); }
  });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 max-lg:min-h-9 text-[12px] text-[#3B4A42] hover:underline">
        <Package className="h-4 w-4" strokeWidth={1.8} /> {t("Package rules")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Lesson package rules")}
        description={t("For students on a lesson package. Monthly and whole-course students are not affected.")}>
        <div className="space-y-4">
          <FieldLabel label={t("Which lessons use up a package")}>
            <select value={c} onChange={(e) => setC(e.target.value as PackageCounting)} className={inputClass}>
              {(Object.keys(COUNTING_LABEL) as PackageCounting[]).map((k) => <option key={k} value={k}>{t(COUNTING_LABEL[k])}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Invoice the next package when this many lessons are left")}>
            <input type="number" min={0} max={10} value={n} onChange={(e) => setN(Number(e.target.value))} className={inputClass} />
          </FieldLabel>
          {error && <p className="text-[12.5px] text-[#B4483D]">{t(error)}</p>}
          <button type="button" onClick={save} disabled={pending} className={buttonPrimary}>{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("Save")}</button>
        </div>
      </Dialog>
    </>
  );
}
