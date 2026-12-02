"use client";

import { useState, useTransition } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { setAutoBilling } from "../actions";

/** Shows whether invoices are created automatically each month; the owner can switch it. */
export function AutoBilling({ on, canChange }: { on: boolean; canChange: boolean }) {
  const t = useT();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const toggle = () => start(async () => {
    setError(undefined);
    const r = await setAutoBilling(!value);
    if (r.error) setError(r.error);
    else setValue(!value);
  });
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <span className="inline-flex items-center gap-2 text-[12px] text-[#3B4A42]"
        title={t("When on, every active student gets the month's invoice automatically early each morning, from the 1st. Switching it on mid-month bills everyone not yet billed the next morning, and families are notified. Cancelled invoices are never recreated.")}>
        <CalendarClock className="h-4 w-4" strokeWidth={1.8} />
        {t("Automatic monthly invoices")}
        <button type="button" role="switch" aria-checked={value} disabled={!canChange || pending} onClick={toggle}
          className={cn("relative h-5 w-9 rounded-full transition-colors disabled:cursor-default",
            value ? "bg-[#12392B]" : "bg-[#D9CFC7]", canChange && "hover:opacity-90")}>
          <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all", value ? "left-[18px]" : "left-0.5")} />
        </button>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="font-medium">{value ? t("On") : t("Off")}</span>}
      </span>
      {error && <span className="text-[10.5px] text-[#B4483D]">{t(error)}</span>}
    </span>
  );
}
