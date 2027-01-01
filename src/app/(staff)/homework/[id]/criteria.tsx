"use client";

import { useState } from "react";
import { FieldLabel } from "@/components/ui/dialog";
import { cn, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { aiValue, ALL_SPEAKING, handState, markByHand, type AiMarks, type HandPart, type HandResult } from "@/lib/assessment/by-hand";
import { asLevel, LEVEL_EXPECTS, MARK_LABEL } from "@/lib/assessment/levels";
import { bandText, LEVEL_NOTE, type AssessmentItem } from "@/lib/assessment/view";
import type { Question } from "@/lib/questions";

/**
 * What the form means for the save. `result`: every criterion is there. `incomplete`: some are and some are not, so nothing may be
 * saved. `send`: the marks or the notes are the mentor's, so they go with the result. `count`: put the band and the score into the fields.
 */
export type CriteriaState = { result: HandResult | null; incomplete: boolean; send: boolean; count: boolean };

/**
 * Marking by criteria: a band for each criterion of an IELTS task, or a mark
 * out of 5 for the level of anything else, and feedback for each task; from
 * these come the band and the score. With an AI result the form opens on its
 * marks, exactly as they are (6.25 stays 6.25): opening it, or "Use these
 * marks" with nothing changed, leaves the AI's band and score alone.
 */
export function CriteriaByHand({ parts, questions, auto, before, notes, sameAi = true, whole, level, onState, ai, aiResult }: {
  parts: HandPart[]; questions: Question[]; auto?: { earned: number; total: number; weight?: number | null }; before?: Record<string, AssessmentItem> | null;
  /** The mentor's notes on each task in the result the student has. */
  notes?: Record<string, AssessmentItem> | null;
  /** The marks given before correct the AI result that is on the screen now. */
  sameAi?: boolean;
  /** The homework can have an overall band. */
  whole: boolean; level?: string | null; onState: (s: CriteriaState) => void;
  /** The AI's marks: the start when the mentor has given none, and the form stays closed until it is needed. */
  ai?: AiMarks | null; aiResult?: { band: number | null; score: number | null } | null;
}) {
  const t = useT();
  const [start] = useState(() => handState(before, ai ?? {}, notes, sameAi));
  const [{ bands, feedback }, setMarks] = useState(start);
  const [kept, setKept] = useState(!!before);   // the marks given before still stand
  const mark = (b: typeof bands, f: typeof feedback) => markByHand(questions, parts, b, f, auto, ai ?? {}, aiResult);
  const r = mark(bands, feedback);
  const given = parts.flatMap((p) => p.criteria.map((c) => bands[`${p.key}:${c}`])), some = given.some((n) => n != null);
  const hasAi = Object.keys(ai ?? {}).length > 0;
  const tell = (b: typeof bands, f: typeof feedback, count: boolean, still = kept) => {
    const x = mark(b, f), noted = parts.some((p) => (f[p.key] ?? "").trim() !== (start.feedback[p.key] ?? "").trim());
    const any = parts.some((p) => p.criteria.some((c) => b[`${p.key}:${c}`] != null));
    onState({ result: x, incomplete: !x && (any || noted), send: !!x && (x.changed || noted || still), count: count && !!x });
  };
  const change = (key: string, v: number | undefined) => { const next = { ...bands, [key]: v }; setMarks({ bands: next, feedback }); tell(next, feedback, true); };
  const note = (key: string, v: string) => { const next = { ...feedback, [key]: v }; setMarks({ bands, feedback: next }); tell(bands, next, false); };
  const undo = () => { const next = handState(null, ai ?? {}, notes); setKept(false); setMarks(next); tell(next.bands, next.feedback, true, false); };
  // two tasks of the same kind are told apart by their number
  const label = (p: HandPart) => { const i = questions.findIndex((q) => q.id === p.key); return parts.filter((x) => x.label === p.label).length > 1 && i >= 0 ? `${i + 1}. ${t(p.label)}` : t(p.label); };
  return (
    <details className="rounded-[12px] border border-border/70 bg-white/40 p-3 text-[12.5px]" open={!hasAi || !!before}>
      <summary className="cursor-pointer font-semibold">{t(hasAi ? "Correct the marks by criterion (optional)" : "Mark by the criteria (optional)")}</summary>
      {hasAi && <p className="mt-1 text-muted-foreground">{t("Give your own marks where you disagree with the AI. Both are kept: the student gets yours.")} {t("A criterion marked \u201cAI\u201d stays exactly as the AI gave it.")}</p>}
      {parts.map((p) => (
        <fieldset key={p.key} className="mt-2 space-y-2">
          <legend className="font-medium">{label(p)}</legend>
          {p.level && <p className="text-muted-foreground">{t(LEVEL_NOTE, { level: asLevel(level) })} {t(LEVEL_EXPECTS[asLevel(level)][p.key === ALL_SPEAKING ? "speak" : "open"])}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {p.criteria.map((c) => {
              const key = `${p.key}:${c}`, v = bands[key], m = ai?.[key], from = m ? aiValue(m) : undefined, missing = some && v == null;
              const text = (n: number) => `${p.level ? (Number.isInteger(n * 2) ? n : n.toFixed(2)) : bandText(n)}${n === from ? " · AI" : ""}${p.level && MARK_LABEL[n] ? ` · ${t(MARK_LABEL[n])}` : ""}`;
              const list = Array.from({ length: p.level ? 11 : 19 }, (_, n) => (p.level ? 5 : 9) - n / 2);
              if (from != null && !list.includes(from)) list.splice(list.findIndex((n) => n < from), 0, from);   // the mean of several answers
              return (
                <FieldLabel key={c} label={t(c)}>
                  <select value={v ?? ""} className={cn(inputClass, missing && "border-[#B4483D]")} aria-label={`${label(p)}: ${t(c)}`} aria-invalid={missing || undefined}
                    onChange={(e) => change(key, e.target.value === "" ? undefined : Number(e.target.value))}>
                    <option value="">—</option>
                    {list.map((n) => <option key={n} value={n}>{text(n)}</option>)}
                  </select>
                </FieldLabel>
              );
            })}
          </div>
          <FieldLabel label={t(p.key === ALL_SPEAKING ? "Feedback on the speaking" : "Feedback on this task")} hint={t("Optional")}>
            <textarea rows={2} maxLength={2000} value={feedback[p.key] ?? ""} onChange={(e) => note(p.key, e.target.value)}
              aria-label={`${label(p)}: ${t("Feedback")}`} className={`${inputClass} h-auto py-2`} />
          </FieldLabel>
        </fieldset>
      ))}
      {!whole && parts.some((p) => p.key === ALL_SPEAKING && !p.level) && <p className="mt-2 text-[#9A5B1E]">{t("This is practice of a part of Speaking: the student sees the criteria, not a Speaking band. IELTS gives one only for all three parts.")}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="text-muted-foreground">{!r ? t(parts.some((p) => p.level) ? "Fill in every criterion to get the score." : "Fill in every criterion to get the band and the score.")
          : r.band != null ? t("Band {band}, score {score}%", { band: r.band.toFixed(1), score: r.score }) : t("Score {score}%", { score: r.score })}</span>
<span className="flex gap-2">
          {(kept || (r ? r.changed || !hasAi : some)) && <button type="button" onClick={undo} className="h-8 rounded-[9px] px-3 text-[12px] font-medium text-[#3B4A42] underline">{t(hasAi ? "Back to the AI's marks" : "Clear the criteria")}</button>}
          <button type="button" disabled={!r} onClick={() => tell(bands, feedback, true)}
            className="h-8 rounded-[9px] border border-border/80 bg-white px-3 text-[12px] font-medium disabled:opacity-50">{t("Use these marks")}</button>
        </span>
      </div>
    </details>
  );
}
