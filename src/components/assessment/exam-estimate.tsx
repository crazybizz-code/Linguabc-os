import type { T } from "@/i18n";
import type { ExamEstimate } from "@/lib/exams";
import { BAND_BY_HAND, bandText, ESTIMATE_NOTE } from "@/lib/assessment/view";
import { TASK_LABEL } from "@/lib/assessment/tasks";
import type { TaskKind } from "@/lib/assessment/rubrics";

const band = (n: number | null | undefined) => (n == null ? "—" : Number(n).toFixed(1));

/** The whole-test estimate with its parts: for the mentor, and once released for the student and the parent. */
export function ExamEstimateView({ e, t, note = true }: { e: ExamEstimate; t: T; note?: boolean }) {
  const byHand = /by-hand/.test(e.policy ?? "");
  return (
    <div className="rounded-[11px] border border-border/60 bg-white/60 p-3 text-[12.5px]">
      <p className="font-semibold">
        {e.partial && e.exam === "speaking" ? t("Speaking practice: criteria for this part, no Speaking band")
          : e.partial ? t("Writing, one task: estimated band {band}", { band: e.complete ? band(e.band) : "—" })
          : t(e.exam === "speaking" ? "Speaking test: estimated band {band}" : "Writing test: estimated band {band}", { band: e.complete ? band(e.band) : "—" })}
      </p>
      {!e.complete && <p className="mt-0.5 text-[#9A5B1E]">{t("Not complete: an answer is missing or could not be marked, so there is no band for the whole test.")}</p>}
      <ul className="mt-2 divide-y divide-border/50">
        {(e.parts ?? []).map((p) => (
          <li key={p.task} className="flex justify-between gap-3 py-1">
            <span>{t(TASK_LABEL[p.task as TaskKind] ?? p.task)}{p.marked < p.answers && <span className="text-[#9A5B1E]"> · {t("{a} of {b} marked", { a: p.marked, b: p.answers })}</span>}</span>
            {!(e.partial && e.exam === "speaking") && <span className="font-medium tabular-nums">{band(p.band)}</span>}
          </li>
        ))}
      </ul>
      {!!e.criteria?.length && (
        <p className="mt-2 text-muted-foreground">{e.criteria.map((c) => `${t(c.name)} ${byHand ? bandText(Number(c.band)) : Number(c.band).toFixed(2)}`).join(" · ")}</p>
      )}
      {!e.partial && !(e.exam === "speaking" && byHand) && <p className="mt-1.5 text-[11.5px] text-muted-foreground">
        {t(e.exam === "speaking" ? "Jamy's way of counting: each criterion averaged over all answers, then the four together, rounded down to a half band."
          : "Jamy's way of counting: (Task 1 + 2 × Task 2) ÷ 3, rounded down to a half band.")}
      </p>}
      {note && <p className="mt-1 text-[11.5px] text-[#9A5B1E]">{t(byHand ? BAND_BY_HAND : ESTIMATE_NOTE)}</p>}
    </div>
  );
}
