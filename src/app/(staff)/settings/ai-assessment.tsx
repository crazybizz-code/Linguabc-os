"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { setAssessmentSettings } from "./ai-actions";

type Policy = "mentor_approval" | "auto_release";

/** Owner or academic manager (0079 C3): automatic assessment on or off, and how results reach students. Others see it read-only. */
export function AssessmentSwitch({ enabled, policy, autoAllowed, canChange }: { enabled: boolean; policy: Policy; autoAllowed: boolean; canChange: boolean }) {
  const t = useT();
  const [on, setOn] = useState(enabled);
  const [pol, setPol] = useState<Policy>(policy);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const save = (nextOn: boolean, nextPol: Policy) => start(async () => {
    setError(undefined);
    const r = await setAssessmentSettings(nextOn, nextPol);
    if (r.error) setError(r.error); else { setOn(nextOn); setPol(nextPol); }
  });
  const options: [Policy, string, string][] = [
    ["mentor_approval", t("A mentor approves every result"), t("The AI marks the work; the student sees the result once the mentor approves or changes it.")],
    ["auto_release", t("Release clean results automatically"), autoAllowed
      ? t("Results with no warnings go straight to the student. Anything unusual still waits for a mentor, who can change any result later.")
      : t("Not available yet: Jamy turns this on after checking the AI's marks against your mentors' marks.")],
  ];
  return (
    <div className="space-y-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-3">
        <span>{t("Check written and spoken homework with AI")}</span>
        <span className="inline-flex items-center gap-2">
          <button type="button" role="switch" aria-checked={on} disabled={!canChange || pending} onClick={() => save(!on, pol)}
            className={cn("relative h-5 w-9 rounded-full transition-colors disabled:cursor-default", on ? "bg-[#12392B]" : "bg-[#D9CFC7]")}>
            <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} />
          </button>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="font-medium">{on ? t("On") : t("Off")}</span>}
        </span>
      </div>
      <fieldset disabled={!canChange || pending || !on} className="space-y-2 disabled:opacity-60">
        {options.map(([value, label, hint]) => (
          <label key={value} className={cn("flex gap-2 rounded-[10px] border px-3 py-2", pol === value ? "border-[#12392B] bg-white" : "border-border/70")}>
            <input type="radio" name="assessment_policy" checked={pol === value} disabled={value === "auto_release" && !autoAllowed}
              onChange={() => save(on, value)} className="mt-0.5" />
            <span><span className="block font-medium">{label}</span><span className="text-muted-foreground">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      {error && <p className="text-[#B4483D]">{t(error)}</p>}
    </div>
  );
}
