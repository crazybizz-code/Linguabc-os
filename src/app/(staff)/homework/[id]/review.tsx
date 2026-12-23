"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { cn, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { reviewSubmission } from "../../actions";
import { answerText, correctText, type AnswerKey, type Answers, type Marks, type Question, type QuestionGroup } from "@/lib/questions";
import { useT } from "@/i18n/client";
import { draftFeedback, draftSpeakingFeedbackFor, type FeedbackDraft } from "./ai-actions";
import { approveAssessment, retryAssessment } from "./assessment-actions";
import { ESTIMATE_NOTE, FLAG_LABEL, type AssessmentView } from "@/lib/assessment/view";
import { tasksByQuestion } from "@/lib/assessment/release";
import { TASK_LABEL } from "@/lib/assessment/tasks";

export function ReviewDialog({ submissionId, student, questions, groups, answers, keyed, marks, score, feedback, reviewed, ai, recordings, assessment, material }: {
  submissionId: string; student: string; questions: Question[]; groups?: QuestionGroup[];
  answers: Answers; keyed: AnswerKey; marks: Marks;
  score: number | null; feedback: string | null; reviewed: boolean; ai?: boolean;
  /** "speak" answers: question id to a signed link. */
  recordings?: Record<string, string>;
  /** The automatic assessment of this submission, if any. */
  assessment?: AssessmentView;
  /** The homework has a passage or data the AI could read. */
  material?: boolean;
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
      {assessment && <AssessmentPanel submissionId={submissionId} view={assessment} questions={questions} answers={answers} material={!!material} reviewed={reviewed} />}
      <ReviewFields submissionId={submissionId} ai={ai && !assessment?.ai} assessment={assessment} written={questions.some((q) => q.type === "open" && typeof answers[q.id] === "string" && (answers[q.id] as string).trim() !== "")}
        spoken={questions.some((q) => q.type === "speak" && !!recordings?.[q.id])}
        score={score} feedback={feedback} />
    </FormDialog>
  );
}

/**
 * Score, feedback and the AI draft. A separate component so its state starts
 * fresh each time the dialog opens (FormDialog remounts its children).
 */
function ReviewFields({ submissionId, ai, written, spoken, score, feedback, assessment }: {
  submissionId: string; ai?: boolean; written: boolean; spoken: boolean; score: number | null; feedback: string | null;
  assessment?: AssessmentView;
}) {
  const t = useT();
  const aiv = assessment?.ai;
  // before release, the AI's result is the starting point; the mentor's save is an override of it
  const [scoreVal, setScore] = useState(score != null ? String(Math.round(score)) : aiv?.final != null ? String(Math.round(aiv.final)) : "");
  const [text, setText] = useState(feedback ?? aiv?.feedback ?? "");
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
            {draft && (
              <div className="mt-2 space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {t("Estimated band {band} · {n} words", { band: draft.band.toFixed(1), n: draft.words })}
                  <span className="font-normal text-muted-foreground">· {t("Suggested score {n}%", { n: draft.score })}</span>
                  <button type="button" onClick={() => setScore(String(draft.score))} className="rounded-[7px] border border-[#BFAFD9] bg-white px-2 py-0.5 text-[11.5px] font-medium">{t("Use this score")}</button>
                </p>
                <p className="text-[11.5px] text-[#9A5B1E]">{t(ESTIMATE_NOTE)}</p>
                <ul className="space-y-0.5">
                  {draft.criteria.map((c, i) => <li key={i}><span className="font-medium">{c.name} {c.band.toFixed(1)}</span> · {c.comment}</li>)}
                </ul>
                {draft.transcripts?.map((tr, i) => (
                  <details key={i} className="rounded-[8px] bg-white/70 px-2 py-1">
                    <summary className="cursor-pointer font-medium">{t("What the AI heard, recording {n}", { n: i + 1 })}</summary>
                    <p className="mt-1 whitespace-pre-line text-muted-foreground">{tr || "—"}</p>
                  </details>
                ))}
              </div>
            )}
          </div>
        )}
        {aiv && <>
          <input type="hidden" name="assessment_id" value={aiv.id} />
          <input type="hidden" name="expected_release" value={assessment?.release?.id ?? ""} />
          <FieldLabel label={t("Band")} hint={t("Optional. Change it only if you disagree with the AI.")}>
            <input name="band" type="number" min={0} max={9} step={0.5} defaultValue={aiv.band ?? ""} className={inputClass} />
          </FieldLabel>
        </>}
        <FieldLabel label={t("Score (%)")}>
          <input name="score" type="number" min={0} max={100} step={1} required value={scoreVal} onChange={(e) => setScore(e.target.value)} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Feedback for the student")} hint={t("Optional")}>
          <textarea name="feedback" rows={draft ? 8 : 3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} h-auto py-2`} />
        </FieldLabel>
    </>
  );
}

const RELEASED: Record<string, string> = { auto: "released automatically", approved: "approved and released", override: "changed and released", manual: "marked by hand" };

const HOLD: Record<string, string> = {
  limit_day: "The centre's daily AI limit is reached. It continues tomorrow.",
  limit_month: "The centre's monthly AI limit is reached.",
  budget: "The centre's monthly AI budget is spent.",
  budget_reserved: "Waiting: the rest of this month's AI budget is held by work in progress.",
  no_plan: "The centre has no AI plan yet. Mark this work yourself.",
  price_unknown: "Waiting: the AI model's price is not set.",
  ai_unconfigured: "AI is not configured yet.",
  ai_credits: "The AI account is out of credit.",
};

/** The automatic assessment: where it stands, the AI's result, and the mentor's choices. */
function AssessmentPanel({ submissionId, view, questions, answers, material, reviewed }: { submissionId: string; view: AssessmentView; questions: Question[]; answers: Answers; material: boolean; reviewed: boolean }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const live = view.job && (view.job.status === "pending" || view.job.status === "processing");
  const a = view.ai;
  const released = view.release && a && view.release.assessmentId === a.id;
  const run = (fn: () => Promise<{ ok?: boolean; error?: string }>, ok: string) => start(async () => {
    setMsg(undefined);
    const r = await fn();
    if (r.error) setMsg({ error: r.error }); else { setMsg({ ok }); router.refresh(); }
  });
  const tasks = a ? tasksByQuestion(a.made, questions, answers) : {};
  const kinds = Object.values(tasks);
  const prompt = (id: string) => questions.find((q) => q.id === id)?.prompt ?? id;
  return (
    <div className="rounded-[12px] border border-[#D9CFE8] bg-[#F6F2FB] p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          {live ? (view.job!.hold ? t(HOLD[view.job!.hold] ?? "AI assessment is waiting.") : t("The AI is checking this work."))
            : a && a.final == null ? t("The AI could not mark every answer (see the warnings). Give the score yourself.")
            : a ? t("AI estimate (uncalibrated) · band {band} · {score}%", { band: a.band != null ? a.band.toFixed(1) : "—", score: a.final != null ? Math.round(a.final) : "—" })
            : view.job?.status === "failed" ? t("The AI could not check this work. Mark it yourself or ask again.")
            : t("No AI assessment.")}
        </span>
        <span className="flex gap-1.5">
          {a && a.final != null && !reviewed && !live && (
            <button type="button" disabled={pending} onClick={() => run(() => approveAssessment(submissionId, a.id, view.release?.id ?? null), t("Released to the student."))}
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#12392B] px-3 text-[12px] font-medium text-white disabled:opacity-50">
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{t("Approve and release")}
            </button>
          )}
          {!live && (
            <button type="button" disabled={pending} onClick={() => run(() => retryAssessment(submissionId), t("Asked the AI again. Check back in a minute."))}
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#BFAFD9] bg-white px-3 text-[12px] font-medium disabled:opacity-50">
              <RotateCcw className="h-3.5 w-3.5" />{a ? t("Ask AI again") : t("Assess with AI")}
            </button>
          )}
        </span>
      </div>
      {live && <p className="mt-1 text-muted-foreground">{t("You can mark it yourself now; the student then gets your mark.")}</p>}
      {msg?.error && <p className="mt-2 text-[#B4483D]">{t(msg.error)}</p>}
      {msg?.ok && <p className="mt-2 text-[#3F6B4A]">{msg.ok}</p>}
      {a && a.flags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {a.flags.map((f) => <span key={f} className="rounded-[7px] bg-[#FBEEDC] px-2 py-0.5 text-[11.5px] text-[#9A5B1E]">{t(FLAG_LABEL[f] ?? f)}</span>)}
        </p>
      )}
      {a && <p className="mt-1.5 text-[11.5px] text-[#9A5B1E]">{t(ESTIMATE_NOTE)}</p>}
      {kinds.some((k) => k.guessed) && <p className="mt-1 text-[11.5px] text-muted-foreground">{t("Some task types were guessed from the question. Set the task type on the question to be sure the right criteria are used.")}</p>}
      {kinds.some((k) => k.task === "writing_academic_t1") && !material && <p className="mt-1 text-[11.5px] text-[#9A5B1E]">{t("The AI had no chart or table data, so check the figures in the Task 1 report yourself.")}</p>}
      {a && released && <p className="mt-1 text-muted-foreground">{view.release!.kind === "auto" ? t("Released automatically. Save a new mark below to override it.") : t("Released. Save a new mark below to override it.")}</p>}
      {a && !a.redacted && Object.entries(a.items).map(([id, it]) => (
        <details key={id} className="mt-2 rounded-[8px] bg-white/70 px-2 py-1" open={Object.keys(a.items).length === 1}>
          <summary className="cursor-pointer font-medium">{prompt(id).slice(0, 80)} · {t("estimated band {band}", { band: it.band?.toFixed(1) ?? "—" })}</summary>
          {tasks[id] && <p className="mt-1 text-[11.5px] text-muted-foreground">{t(TASK_LABEL[tasks[id].task])}{tasks[id].guessed ? ` (${t("guessed")})` : ""}</p>}
          <ul className="mt-1 space-y-0.5">
            {(it.criteria ?? []).map((c) => <li key={c.name}><span className="font-medium">{t(c.name)} {c.band.toFixed(1)}</span>{c.comment ? ` · ${c.comment}` : ""}</li>)}
          </ul>
          {(it.corrections ?? []).length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {it.corrections!.map((c, i) => <li key={i}><s className="text-[#B4483D]">{c.original}</s> → <span className="text-[#3F6B4A]">{c.better}</span>{c.why ? <span className="text-muted-foreground"> · {c.why}</span> : null}</li>)}
            </ul>
          )}
          {it.transcript && <p className="mt-1 whitespace-pre-line text-muted-foreground">{t("What the AI heard:")} {it.transcript}</p>}
        </details>
      ))}
      {a?.made.release && (
        <p className="mt-2 break-words text-[11px] text-muted-foreground">
          {[...(a.made.rubrics.length ? a.made.rubrics : [t("no rubric recorded")]), a.made.release.prompt, a.made.release.scoring].join(" · ")}
        </p>
      )}
      {view.history.length > 1 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted-foreground">{t("History")}</summary>
          <ol className="mt-1 space-y-0.5 text-muted-foreground">
            {view.history.map((h) => (
              <li key={h.version}>v{h.version} · {h.source === "ai" ? t("AI") : t("Mentor")} · {h.final != null ? `${Math.round(h.final)}%` : "—"}
                {h.band != null ? ` · ${t(h.source === "ai" ? "estimated band {band}" : "band {band}", { band: h.band.toFixed(1) })}` : ""}{h.released ? ` · ${t(RELEASED[h.released] ?? "released")}` : ""} · {new Date(h.at).toLocaleString("en-GB", { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
