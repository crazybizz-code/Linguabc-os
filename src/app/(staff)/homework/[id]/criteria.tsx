"use client";

import { useState } from "react";
import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { examByHand, handParts, type HandBands } from "@/lib/assessment/by-hand";
import type { ExamKind } from "@/lib/exams";
import type { Question } from "@/lib/questions";

/**
 * Marking a test without the AI: a band for each criterion, from which Jamy
 * works out the band and the score the way it does for its own results. The
 * mentor puts them into the fields below with one button and can change them.
 */
export function CriteriaByHand({ exam, questions, onUse }: { exam: ExamKind; questions: Question[]; onUse: (r: { band: number; score: number; lines: string }) => void }) {
  const t = useT();
  const parts = handParts(exam, questions);
  const [bands, setBands] = useState<HandBands>({});
  const r = examByHand(parts, bands);
  return (
    <details className="rounded-[12px] border border-border/70 bg-white/40 p-3 text-[12.5px]" open>
      <summary className="cursor-pointer font-semibold">{t("Mark by the criteria (optional)")}</summary>
      {parts.map((p, i) => (
        <fieldset key={p.label} className="mt-2">
          {parts.length > 1 && <legend className="font-medium">{t(p.label)}</legend>}
          <div className="grid gap-2 sm:grid-cols-2">
            {p.criteria.map((c) => (
              <FieldLabel key={c} label={t(c)}>
                <select value={bands[`${i}:${c}`] ?? ""} className={inputClass} aria-label={`${parts.length > 1 ? `${t(p.label)}: ` : ""}${t(c)}`}
                  onChange={(e) => setBands((b) => ({ ...b, [`${i}:${c}`]: e.target.value === "" ? undefined : Number(e.target.value) }))}>
                  <option value="">—</option>
                  {Array.from({ length: 19 }, (_, n) => 9 - n / 2).map((n) => <option key={n} value={n}>{n.toFixed(1)}</option>)}
                </select>
              </FieldLabel>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">{r ? t("Band {band}, score {score}%", { band: r.band.toFixed(1), score: r.score }) : t("Fill in every criterion to get the band and the score.")}</span>
        <button type="button" disabled={!r} onClick={() => r && onUse({ ...r, lines: r.parts.map((p) => `${parts.length > 1 ? `${t(p.label)}: ` : ""}${p.criteria.map((c) => `${t(c.name)} ${c.band.toFixed(1)}`).join(", ")}`).join("\n") })}
          className="h-8 rounded-[9px] border border-border/80 bg-white px-3 text-[12px] font-medium disabled:opacity-50">{t("Use these marks")}</button>
      </div>
    </details>
  );
}
