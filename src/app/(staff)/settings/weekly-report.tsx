"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { setWeeklyReport } from "../actions";

/** Owner: switch the Saturday report to parents on or off. */
export function WeeklyReportSwitch({ on, canChange }: { on: boolean; canChange: boolean }) {
  const t = useT();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2 text-[12.5px]">
      <button type="button" role="switch" aria-checked={value} disabled={!canChange || pending}
        onClick={() => start(async () => { const r = await setWeeklyReport(!value); if (r.error) setError(r.error); else setValue(!value); })}
        className={cn("relative h-5 w-9 rounded-full transition-colors disabled:cursor-default", value ? "bg-[#12392B]" : "bg-[#D9CFC7]")}>
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all", value ? "left-[18px]" : "left-0.5")} />
      </button>
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="font-medium">{value ? t("On") : t("Off")}</span>}
      {error && <span className="text-[11px] text-[#B4483D]">{t(error)}</span>}
    </span>
  );
}
