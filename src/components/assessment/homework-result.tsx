import type { T } from "@/i18n";
import type { Question } from "@/lib/questions";
import type { ExamEstimate } from "@/lib/exams";
import { ExamEstimateView } from "./exam-estimate";
import { TestResult, type TestResultView } from "./test-result";
import { ALL_SPEAKING } from "@/lib/assessment/by-hand";
import { BAND_BY_HAND, criterionMark, ESTIMATE_NOTE, itemMark, LEVEL_NOTE, SCORE_NOTE, type AssessmentItem } from "@/lib/assessment/view";

/** What my_homework_result returns about the score and the automatic assessment. */
export type ResultView = {
  status: string; score: number | null; feedback: string | null;
  assessment_state?: "checking" | "teacher";
  /** A whole Reading or Listening test (0101). */
  test?: TestResultView;
  assessment?: { band?: number; by_teacher?: boolean; /** The mentor marked it without an AI result. */ by_hand?: boolean; items?: Record<string, AssessmentItem>; exam?: ExamEstimate | null };
};

/**
 * The student's result card body: the score, or "being checked" while an AI
 * assessment is queued, and after release the bands, criteria and
 * corrections. Only released results reach here (my_homework_result).
 */
export function HomeworkResult({ res, questions, t }: { res: ResultView; questions: Question[]; t: T }) {
  return (
    <>
      {res.score != null
        ? <p className="text-[30px] font-semibold tracking-[-0.03em]">{Math.round(Number(res.score))}%</p>
        : res.status === "submitted"
          ? res.assessment_state === "checking"
            ? <p className="text-[15px] font-medium text-[#3E6378]">{t("Being checked")}<span className="mt-1 block text-[12.5px] font-normal text-muted-foreground">{t("Your written or spoken answers are being checked. Your result will appear here, usually within a few minutes; your teacher may look at it first.")}</span></p>
            : <p className="text-[15px] font-medium text-[#9A5B1E]">{t("Waiting for review")}<span className="mt-1 block text-[12.5px] font-normal text-muted-foreground">{t("Your teacher will mark the written or spoken part and set the score.")}</span></p>
          : <p className="text-[30px] font-semibold tracking-[-0.03em]">—</p>}
      {res.test && <TestResult r={res.test} t={t} />}
      {res.assessment?.band != null && <p className="mt-1 text-[13px] font-medium">{t("Estimated practice band {band}", { band: res.assessment.band.toFixed(1) })}</p>}
      {res.assessment?.band != null
        ? <p className="mt-0.5 text-[11.5px] text-[#9A5B1E]">{t(!res.assessment.by_hand && (res.assessment.items || res.assessment.exam) ? ESTIMATE_NOTE : BAND_BY_HAND)}</p>
        : !res.assessment?.by_hand && Object.keys(res.assessment?.items ?? {}).length > 0 && <p className="mt-0.5 text-[11.5px] text-[#9A5B1E]">{t(SCORE_NOTE)}</p>}
      {res.assessment?.exam && <div className="mt-3"><ExamEstimateView e={res.assessment.exam} t={t} note={false} /></div>}
      {res.feedback && <p className="mt-2 rounded-[11px] bg-[#F5ECE8]/80 px-3 py-2.5 text-[13px]"><span className="font-medium">{t(res.assessment && !res.assessment.by_teacher ? "Feedback:" : "Mentor feedback:")}</span> {res.feedback}</p>}
      {res.assessment && !res.assessment.by_teacher && <p className="mt-2 text-[11.5px] text-muted-foreground">{t("Checked automatically. Your teacher can change this result.")}</p>}
      {Object.entries(res.assessment?.items ?? {}).filter(([, it]) => it.criteria?.length || it.corrections?.length || (it.feedback && !res.feedback?.includes(it.feedback))).map(([qid, it]) => (
        <details key={qid} open={res.assessment?.by_hand} className="mt-3 rounded-[11px] border border-border/60 px-3 py-2 text-[13px]">
          <summary className="cursor-pointer font-medium">{[qid === ALL_SPEAKING ? t("Speaking") : (questions.find((q) => q.id === qid)?.prompt ?? "").slice(0, 70), itemMark(it, t)].filter(Boolean).join(" · ")}</summary>
          {it.scale === "level" && <p className="mt-1.5 text-[11.5px] text-muted-foreground">{t(LEVEL_NOTE, { level: it.level ?? "" })}</p>}
          <ul className="mt-1.5 space-y-0.5">
            {(it.criteria ?? []).map((c) => <li key={c.name}><span className="font-medium">{t(c.name)} {criterionMark(c)}</span>{c.comment ? ` · ${c.comment}` : ""}</li>)}
          </ul>
          {(it.corrections ?? []).length > 0 && <>
            <p className="mt-2 font-medium">{t("Try this")}</p>
            <ul className="space-y-0.5">{it.corrections!.map((c, i) => <li key={i}><s className="text-[#B4483D]">{c.original}</s> → <span className="text-[#3F6B4A]">{c.better}</span>{c.why ? <span className="text-muted-foreground"> · {c.why}</span> : null}</li>)}</ul>
          </>}
          {it.feedback && !res.feedback?.includes(it.feedback) && <p className="mt-2 text-muted-foreground">{it.feedback}</p>}
        </details>
      ))}
    </>
  );
}
