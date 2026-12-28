"use client";

import { useState } from "react";
import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { ALL_SPEAKING, handState, markByHand, type HandPart, type HandResult } from "@/lib/assessment/by-hand";
import { asLevel, LEVEL_EXPECTS, MARK_LABEL } from "@/lib/assessment/levels";
import { LEVEL_NOTE, type AssessmentItem } from "@/lib/assessment/view";
import type { Question } from "@/lib/questions";

/**
 * Marking by criteria without the AI: a band for each criterion of an IELTS
 * task, or a mark out of 5 for the level of anything else, and feedback for
 * each task; from these Jamy works out the band and the score. "Use these
 * marks" puts them into the fields below; after that every change here goes
 * there too, and the student gets the criteria with the result.
 */
export function CriteriaByHand({ parts, questions, auto, before, whole, level, onUse, ai }: {
  parts: HandPart[]; questions: Question[]; auto?: { earned: number; total: number; weight?: number | null }; before?: Record<string, AssessmentItem> | null;
  /** The homework can have an overall band. */
  whole: boolean; level?: string | null; onUse: (r: HandResult | null) => void;
  /** The AI's marks: the start when the mentor has given none, and the form stays closed until it is needed. */
  ai?: Record<string, AssessmentItem> | null;
}) {
  const t = useT();
  const [{ bands, feedback }, setMarks] = useState(() => handState(before ?? ai));
  const [used, setUsed] = useState(!!before);
  const r = markByHand(questions, parts, bands, feedback, auto);
  const change = (next: { bands: typeof bands; feedback: typeof feedback }) => { setMarks(next); if (used) onUse(markByHand(questions, parts, next.bands, next.feedback, auto)); };
  // two tasks of the same kind are told apart by their number
  const label = (p: HandPart) => { const i = questions.findIndex((q) => q.id === p.key); return parts.filter((x) => x.label === p.label).length > 1 && i >= 0 ? `${i + 1}. ${t(p.label)}` : t(p.label); };
  return (
    <details className="rounded-[12px] border border-border/70 bg-white/40 p-3 text-[12.5px]" open={!ai || !!before}>
      <summary className="cursor-pointer font-semibold">{t(ai ? "Correct the marks by criterion (optional)" : "Mark by the criteria (optional)")}</summary>
      {ai && <p className="mt-1 text-muted-foreground">{t("Give your own marks where you disagree with the AI. Both are kept: the student gets yours.")}</p>}
      {parts.map((p) => (
        <fieldset key={p.key} className="mt-2 space-y-2">
          <legend className="font-medium">{label(p)}</legend>
          {p.level && <p className="text-muted-foreground">{t(LEVEL_NOTE, { level: asLevel(level) })} {t(LEVEL_EXPECTS[asLevel(level)][p.key === ALL_SPEAKING ? "speak" : "open"])}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {p.criteria.map((c) => (
              <FieldLabel key={c} label={t(c)}>
                <select value={bands[`${p.key}:${c}`] ?? ""} className={inputClass} aria-label={`${label(p)}: ${t(c)}`}
                  onChange={(e) => change({ feedback, bands: { ...bands, [`${p.key}:${c}`]: e.target.value === "" ? undefined : Number(e.target.value) } })}>
                  <option value="">—</option>
                  {p.level ? Array.from({ length: 11 }, (_, n) => 5 - n / 2).map((n) => <option key={n} value={n}>{MARK_LABEL[n] ? `${n} · ${t(MARK_LABEL[n])}` : n}</option>)
                    : Array.from({ length: 19 }, (_, n) => 9 - n / 2).map((n) => <option key={n} value={n}>{n.toFixed(1)}</option>)}
                </select>
              </FieldLabel>
            ))}
          </div>
          <FieldLabel label={t(p.key === ALL_SPEAKING ? "Feedback on the speaking" : "Feedback on this task")} hint={t("Optional")}>
            <textarea rows={2} maxLength={2000} value={feedback[p.key] ?? ""} onChange={(e) => change({ bands, feedback: { ...feedback, [p.key]: e.target.value } })}
              aria-label={`${label(p)}: ${t("Feedback")}`} className={`${inputClass} h-auto py-2`} />
          </FieldLabel>
        </fieldset>
      ))}
      {!whole && parts.some((p) => p.key === ALL_SPEAKING && !p.level) && <p className="mt-2 text-[#9A5B1E]">{t("This is practice of a part of Speaking: the student sees the criteria, not a Speaking band. IELTS gives one only for all three parts.")}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="text-muted-foreground">{!r ? t(parts.some((p) => p.level) ? "Fill in every criterion to get the score." : "Fill in every criterion to get the band and the score.")
          : r.band != null ? t("Band {band}, score {score}%", { band: r.band.toFixed(1), score: r.score }) : t("Score {score}%", { score: r.score })}</span>
        <button type="button" disabled={!r || used} onClick={() => { setUsed(true); onUse(r); }}
          className="h-8 rounded-[9px] border border-border/80 bg-white px-3 text-[12px] font-medium disabled:opacity-50">{t("Use these marks")}</button>
      </div>
    </details>
  );
}
