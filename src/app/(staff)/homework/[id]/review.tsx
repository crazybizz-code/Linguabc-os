"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { cn, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { reviewSubmission } from "../../actions";
import { answerText, correctText, type AnswerKey, type Answers, type Marks, type Question, type QuestionGroup } from "@/lib/questions";
import { useT } from "@/i18n/client";
import { draftFeedback, draftSpeakingFeedbackFor, type FeedbackDraft } from "./ai-actions";

export function ReviewDialog({ submissionId, student, questions, groups, answers, keyed, marks, score, feedback, reviewed, ai, recordings }: {
  submissionId: string; student: string; questions: Question[]; groups?: QuestionGroup[];
  answers: Answers; keyed: AnswerKey; marks: Marks;
  score: number | null; feedback: string | null; reviewed: boolean; ai?: boolean;
  /** "speak" answers: question id to a signed link. */
  recordings?: Record<string, string>;
}) {
  const t = useT();
  const manual = (q: Question) => q.type === "open" || q.type === "speak";
  return (
    <FormDialog subtle trigger={reviewed ? t("Edit review") : t("Review")} title={student} submitLabel={t("Save review")} action={reviewSubmission}
      description={questions.every((q) => q.type === "speak") ? t("Listen to the recordings and set the score.")
        : questions.every(manual) ? t("Read the written answers and set the score.")
        : questions.some((q) => q.type === "speak") && !questions.some((q) => q.type === "open") ? t("Multiple-choice answers were marked automatically. Listen to the recordings and set the final score.")
        : questions.some(manual) ? t("Multiple-choice answers were marked automatically. Read the written answers and set the final score.") : t("The score was calculated automatically. Adjust it if needed and leave a short note for the student.")}>
      <input type="hidden" name="submission_id" value={submissionId} />
      <ol className="max-h-[42vh] space-y-3 overflow-y-auto rounded-[12px] border border-border/70 bg-white/40 p-3">
        {questions.map((q, n) => {
          const mine = answerText(q, answers[q.id], groups);
          const mark = marks[q.id];
          const ok = mark ? mark.earned === mark.total : null;
          const partly = mark ? mark.earned > 0 && mark.earned < mark.total : false;
          return (
            <li key={q.id} className="text-[12.5px]">
              <p className="flex gap-1.5 font-medium">
                {ok === null ? <span className="text-muted-foreground">–</span>
                  : ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3F6B4A]" />
                  : <X className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", partly ? "text-[#9A5B1E]" : "text-[#B4483D]")} />}
                <span className="whitespace-pre-line">{n + 1}. {q.prompt}</span>
              </p>
              {q.type === "speak" ? (
                recordings?.[q.id]
                  ? <audio controls preload="none" src={recordings[q.id]} className="ml-5 mt-1 h-9 w-[calc(100%-1.25rem)]" />
                  : <p className="ml-5 mt-0.5 text-muted-foreground">{t("No recording")}</p>
              ) : (
                <p className={cn("ml-5 mt-0.5 whitespace-pre-line", ok === null ? "" : ok ? "text-[#3F6B4A]" : "text-[#B4483D]")}>
                  {mine ?? t("No answer")}
                </p>
              )}
              {ok === false && <p className="ml-5 text-muted-foreground">{t("Correct:")} {correctText(q, keyed[q.id], groups)}</p>}
              {mark && mark.total > 1 && q.type !== "speak" && <p className="ml-5 text-[11px] text-muted-foreground">{mark.earned}/{mark.total}</p>}
            </li>
          );
        })}
      </ol>
      <ReviewFields submissionId={submissionId} ai={ai} written={questions.some((q) => q.type === "open" && typeof answers[q.id] === "string" && (answers[q.id] as string).trim() !== "")}
        spoken={questions.some((q) => q.type === "speak" && !!recordings?.[q.id])}
        score={score} feedback={feedback} />
    </FormDialog>
  );
}

/**
 * Score, feedback and the AI draft. A separate component so its state starts
 * fresh each time the dialog opens (FormDialog remounts its children).
 */
function ReviewFields({ submissionId, ai, written, spoken, score, feedback }: {
  submissionId: string; ai?: boolean; written: boolean; spoken: boolean; score: number | null; feedback: string | null;
}) {
  const t = useT();
  const [scoreVal, setScore] = useState(score != null ? String(Math.round(score)) : "");
  const [text, setText] = useState(feedback ?? "");
  const [draft, setDraft] = useState<FeedbackDraft["draft"]>();
  const [aiError, setAiError] = useState<string>();
  const [pending, start] = useTransition();
  // The suggested score is shown, never filled in: the teacher decides.
  const askAi = (kind: "writing" | "speaking") => start(async () => {
    setAiError(undefined);
    const r = kind === "speaking" ? await draftSpeakingFeedbackFor(submissionId) : await draftFeedback(submissionId);
    if (r.error || !r.draft) { setAiError(r.error ?? "Something went wrong. Try again."); return; }
    setDraft(r.draft);
    setText(r.draft.text);
  });
  return (
    <>
        {ai && (written || spoken) && (
          <div className="rounded-[12px] border border-[#D9CFE8] bg-[#F6F2FB] p-3 text-[12.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">{draft ? t("AI draft. Check it before saving: the student sees only what you save.")
                : written ? t("Get a band estimate and a feedback draft for the written answers.")
                : t("Get a band estimate, a transcript and a feedback draft for the recordings.")}</span>
              <span className="flex gap-1.5">
                {[...(written ? ["writing" as const] : []), ...(spoken ? ["speaking" as const] : [])].map((k) => (
                  <button key={k} type="button" onClick={() => askAi(k)} disabled={pending}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#BFAFD9] bg-white px-3 text-[12px] font-medium disabled:opacity-50">
                    {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {k === "speaking" ? t("Speaking feedback with AI") : draft ? t("Ask again") : t("Draft feedback with AI")}
                  </button>
                ))}
              </span>
            </div>
            {aiError && <p className="mt-2 text-[#B4483D]">{t(aiError)}</p>}
            {draft && (() => {
              const a = draft.assessment;
              const fmt = (b: number | null) => (b == null ? "—" : b.toFixed(1));
              return (
                <div className="mt-2 space-y-1.5">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {a.section.band != null ? t("Estimated band {band}", { band: fmt(a.section.band) }) : t("No band: see the notes below")}
                    {a.skill === "writing" && <span className="font-normal text-muted-foreground">· {t("{n} words", { n: a.tasks.reduce((n, x) => n + (x.words ?? 0), 0) })}</span>}
                    {a.score != null && <>
                      <span className="font-normal text-muted-foreground">· {t("Suggested score {n}%", { n: a.score })}</span>
                      <button type="button" onClick={() => setScore(String(a.score))} className="rounded-[7px] border border-[#BFAFD9] bg-white px-2 py-0.5 text-[11.5px] font-medium">{t("Use this score")}</button>
                    </>}
                  </p>
                  {a.tasks.length > 1 && <p className="text-muted-foreground">{t(a.section.rule)}</p>}
                  {a.tasks.map((task, ti) => (
                    <div key={ti}>
                      {(a.tasks.length > 1 || task.guessed) && (
                        <p className="font-medium">{t(task.label)} · {fmt(task.band)}{task.guessed ? ` · ${t("type guessed")}` : ""}</p>
                      )}
                      <ul className="space-y-0.5">
                        {task.criteria.map((c) => <li key={c.key}><span className="font-medium">{t(c.name)} {fmt(c.band)}</span> · {c.comment}</li>)}
                      </ul>
                    </div>
                  ))}
                  {a.warnings.length > 0 && (
                    <ul className="space-y-0.5 rounded-[8px] bg-[#FBEEDC] px-2 py-1.5 text-[#9A5B1E]">
                      {a.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  )}
                  {a.transcripts?.map((tr, i) => (
                    <details key={i} className="rounded-[8px] bg-white/70 px-2 py-1">
                      <summary className="cursor-pointer font-medium">{t("What the AI heard, recording {n}", { n: i + 1 })}</summary>
                      <p className="mt-1 whitespace-pre-line text-muted-foreground">{tr || "—"}</p>
                    </details>
                  ))}
                  <p className="text-[11px] text-muted-foreground">
                    {t("Practice estimate with Jamy's own rubric, not an official IELTS score.")} {a.provenance.rubrics.join(", ")} · {a.provenance.prompt} · {a.provenance.model || "—"}
                    {a.provenance.calibration !== "calibrated" && ` · ${t("not yet calibrated")}`}
                  </p>
                </div>
              );
            })()}
          </div>
        )}
        <FieldLabel label={t("Score (%)")}>
          <input name="score" type="number" min={0} max={100} step={1} required value={scoreVal} onChange={(e) => setScore(e.target.value)} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Feedback for the student")} hint={t("Optional")}>
          <textarea name="feedback" rows={draft ? 8 : 3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} h-auto py-2`} />
        </FieldLabel>
    </>
  );
}
