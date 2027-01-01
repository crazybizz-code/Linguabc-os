"use client";

import { startTransition, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { cn, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { reviewSubmission } from "../../actions";
import { answerText, correctText, type AnswerKey, type Answers, type Marks, type Question, type QuestionGroup } from "@/lib/questions";
import { useT } from "@/i18n/client";
import { approveAssessment, requestAssessment } from "./assessment-actions";
import { asScores, assessmentStatus, criterionMark, ESTIMATE_NOTE, FLAG_LABEL, itemMark, LEVEL_NOTE, type AssessmentView } from "@/lib/assessment/view";
import { isBeta, tasksByQuestion } from "@/lib/assessment/release";
import { ExamEstimateView } from "@/components/assessment/exam-estimate";
import { Media } from "@/components/homework/media";
import { hasBand, hasCriteria, speakingIsWhole, TASK_LABEL } from "@/lib/assessment/tasks";
import { aiMarks, handParts, handState, markByHand, type HandItems, type HandPart } from "@/lib/assessment/by-hand";
import { CriteriaByHand, type CriteriaState } from "./criteria";

const SCORE_NOTE_STAFF = "AI estimate, not calibrated. Read the work before you approve it.";
const INCOMPLETE = "Some criteria have no mark. Give every criterion a mark, or go back to the marks you started with.";
const NO_BAND = "The band is empty. Give a band from 0 to 9.";
/** The marks given before, as they are sent when the mentor only changes something else. Null when one of them can't be kept. */
function sentAgain(parts: HandPart[], questions: Question[], auto: { earned: number; total: number; weight?: number | null }, a: AssessmentView, ai: AssessmentView["ai"] | undefined): HandItems | null {
  const from = ai ? aiMarks(ai.items, parts, questions) : {}, s = handState(a.mine, from, a.notes, !!ai && a.mineOf === ai.id);
  return markByHand(questions, parts, s.bands, s.feedback, auto, from)?.items ?? null;
}
const NO_ASSESSMENT: AssessmentView = { job: null, ai: null, release: null, history: [] };

export function ReviewDialog({ submissionId, student, questions, groups, answers, keyed, marks, score, feedback, reviewed, ai, recordings, assessment, material, weight, course, level, byMentor }: {
  submissionId: string; student: string; questions: Question[]; groups?: QuestionGroup[];
  answers: Answers; keyed: AnswerKey; marks: Marks;
  score: number | null; feedback: string | null; reviewed: boolean;
  /** The app has an AI provider, so an assessment can be asked for. */
  ai?: boolean;
  /** "speak" answers: question id to a signed link. */
  recordings?: Record<string, string>;
  /** The automatic assessment of this submission, if any. */
  assessment?: AssessmentView;
  /** The homework has a passage or data the AI could read. */
  material?: boolean;
  /** How much the automatically marked questions count (assignment_weights). */
  weight?: number | null;
  /** Only IELTS work has bands (assignments.course). */
  course?: string;
  /** General English is marked by it (assignments.level). */
  level?: string | null;
  /** The AI does not mark spoken work here (0091): said once, in place of the AI panel. */
  byMentor?: boolean;
}) {
  const t = useT();
  const manual = (q: Question) => q.type === "open" || q.type === "speak";
  const answered = questions.some((q) => manual(q) && typeof answers[q.id] === "string" && (answers[q.id] as string).trim() !== "");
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
                <span className="whitespace-pre-line">{n + 1}. {q.prompt}{q.followup && <span className="ml-1.5 rounded-[6px] bg-[#EFE8F8] px-1.5 py-0.5 text-[11px] font-normal text-[#5B4A7A]">{t(q.asked === "ai" ? "follow-up, asked by the AI" : "follow-up")}</span>}</span>
              </p>
              <div className="ml-5"><Media of={q} t={t} /></div>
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
      {byMentor && !assessment?.ai && <p className="rounded-[12px] border border-border/70 bg-white/40 p-3 text-[12.5px] text-muted-foreground">{t("Speaking is marked by the teacher for now. Listen to each recording; the student sees your mark, band and feedback.")}</p>}
      {(assessment?.ai || (assessment && !byMentor) || (ai && answered)) && (
        <AssessmentPanel submissionId={submissionId} view={assessment ?? NO_ASSESSMENT} canAsk={!!ai && answered} questions={questions} answers={answers} material={!!material} reviewed={reviewed} course={course} level={level} />
      )}
      <ReviewFields assessment={assessment} score={score} feedback={feedback} banded={hasBand(course, questions)} course={course} level={level} questions={questions}
        auto={{ ...Object.values(marks).reduce((n, m) => ({ earned: n.earned + m.earned, total: n.total + m.total }), { earned: 0, total: 0 }), weight }} />
    </FormDialog>
  );
}

/**
 * Score and feedback. A separate component so its state starts fresh each
 * time the dialog opens (FormDialog remounts its children). Until the mentor
 * types, the fields follow the page: an AI result that arrives while the
 * dialog is open fills them, and never replaces what the mentor wrote.
 */
function ReviewFields({ score, feedback, assessment, banded, course, level, questions, auto }: { score: number | null; feedback: string | null; assessment?: AssessmentView; banded: boolean; course?: string; level?: string | null; questions: Question[]; auto: { earned: number; total: number; weight?: number | null } }) {
  const t = useT();
  const aiv = assessment?.ai;
  // Before release, the AI's result is the starting point, shown exactly (80.29, not 80): saved as it is, it is
  // an approval; the database records an override only when the score or band changed.
  const [typedScore, setScore] = useState<string>();
  const [typedText, setText] = useState<string>();
  const [typedBand, setBand] = useState<string>();
  const byHand = handParts(course, questions);
  // the marks go with the save when they are the mentor's: given before, or changed here
  const [marks, setMarks] = useState<CriteriaState>();
  const again = assessment?.mine && !marks;   // opened again and not touched: the same marks as before
  const start = score ?? aiv?.final;
  const band = assessment?.release ? assessment.release.band ?? aiv?.band : aiv?.band;   // what the student has now, else the AI's
  const opened = again ? sentAgain(byHand, questions, auto, assessment!, aiv) : null;
  const items: HandItems | null = marks ? (marks.send ? marks.result!.items : null) : opened;
  const counted = !!items && (again || !!marks?.result?.changed);   // the band comes from the criteria
  const bandValue = typedBand ?? (band != null ? String(band) : ""), bandWas = banded && band != null;
  const text = typedText ?? feedback ?? aiv?.feedback ?? "";
  return (
    <>
      {aiv && <>
        <input type="hidden" name="assessment_id" value={aiv.id} />
        <input type="hidden" name="expected_release" value={assessment?.release?.id ?? ""} />
      </>}
      {byHand.length > 0 && <CriteriaByHand key={aiv?.id ?? ""} parts={byHand} questions={questions} auto={auto} before={assessment?.mine} notes={assessment?.notes} sameAi={!!aiv && assessment?.mineOf === aiv.id}
        ai={aiv ? aiMarks(aiv.items, byHand, questions) : null} aiResult={aiv ? { band: aiv.band, score: aiv.final } : null} whole={banded} level={level} onState={(m) => {
          setMarks(m);
          if (m.count && m.result) { setBand(m.result.band != null ? String(m.result.band) : ""); setScore(String(m.result.score)); }
        }} />}
      {marks?.incomplete && <p role="alert" className="rounded-[10px] bg-[#F8E1DE] px-3 py-2.5 text-[12.5px] text-[#B4483D]">{t(INCOMPLETE)}</p>}
      <input type="hidden" name="criteria" value={marks?.incomplete || (again && !opened) ? "incomplete" : ""} />
      {items && <input type="hidden" name="items" value={JSON.stringify(items)} />}
      {bandWas && <input type="hidden" name="band_was" value="1" />}
      {banded && (
        <FieldLabel label={t("Band")} hint={t(counted ? "Worked out from the criteria." : band == null ? "Optional. The band you give for the whole work." : "Optional. Change it only if you disagree with the AI.")}>
          <input name="band" type="number" min={0} max={9} step={0.5} value={bandValue} readOnly={counted} onChange={(e) => setBand(e.target.value)} className={inputClass} />
          {bandWas && bandValue === "" && <p role="alert" className="mt-1 text-[12px] text-[#B4483D]">{t(NO_BAND)}</p>}
        </FieldLabel>
      )}
      <FieldLabel label={t("Score (%)")}>
        <input name="score" type="number" min={0} max={100} step="any" required value={typedScore ?? (start != null ? String(start) : "")} onChange={(e) => setScore(e.target.value)} className={inputClass} />
      </FieldLabel>
      <FieldLabel label={t("Feedback for the student")} hint={t("Optional")}>
        <textarea name="feedback" rows={text.length > 200 ? 8 : 3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} h-auto py-2`} />
      </FieldLabel>
    </>
  );
}

const RELEASED: Record<string, string> = { auto: "released automatically", approved: "approved and released", override: "changed and released", manual: "marked by hand" };

/** The automatic assessment: where it stands, the AI's result, and the mentor's choices. */
function AssessmentPanel({ submissionId, view, canAsk, questions, answers, material, reviewed, course, level }: { submissionId: string; view: AssessmentView; canAsk: boolean; questions: Question[]; answers: Answers; material: boolean; reviewed: boolean; course?: string; level?: string | null }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const { live, text, note } = assessmentStatus(view);
  const a = view.ai;
  const released = view.release && a && view.release.assessmentId === a.id;
  const spokenPart = !speakingIsWhole(questions);   // criteria and feedback, no band
  const run = <R extends { error?: string }>(fn: () => Promise<R>, ok: (r: R) => string) => start(async () => {
    setMsg(undefined);
    const r = await fn();
    // in one transition: the buttons stay disabled until the refreshed state is on screen
    startTransition(() => { setMsg(r.error ? { error: r.error } : { ok: ok(r) }); if (!r.error) router.refresh(); });
  });
  const tasks = a ? tasksByQuestion(a.made, questions, answers) : {};
  const kinds = Object.values(tasks);
  const banded = (id: string) => { const q = questions.find((x) => x.id === id); return !!q && hasCriteria(course, q); };
  const prompt = (id: string) => questions.find((q) => q.id === id)?.prompt ?? id;
  return (
    <div className="rounded-[12px] border border-[#D9CFE8] bg-[#F6F2FB] p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          {isBeta(a?.made.release?.prompt) && <span className="mr-1.5 rounded-[6px] bg-[#5B4A7A] px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-white">{t("Beta")}</span>}
          {t(text, { band: a?.band != null ? a.band.toFixed(1) : "—", score: a?.final ?? "—" })}
        </span>
        <span className="flex gap-1.5">
          {a && a.final != null && !reviewed && !live && (
            <button type="button" disabled={pending} onClick={() => run(() => approveAssessment(submissionId, a.id, view.release?.id ?? null), () => t("Released to the student."))}
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#12392B] px-3 text-[12px] font-medium text-white disabled:opacity-50">
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{t("Approve and release")}
            </button>
          )}
          {!live && canAsk && (
            <button type="button" disabled={pending} onClick={() => run(() => requestAssessment(submissionId, a?.id ?? null), (r) => r.state === "ready" ? t("The AI result is ready.")
              : r.state === "running" ? t("The AI is already checking this work.") : t("Asked the AI. The result appears here by itself."))}
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[#BFAFD9] bg-white px-3 text-[12px] font-medium disabled:opacity-50">
              <RotateCcw className="h-3.5 w-3.5" />{a ? t("Ask AI again") : t("Assess with AI")}
            </button>
          )}
        </span>
      </div>
      {view.release && view.final && reviewed && (
        <p className="mt-1 font-medium text-[#17211D]">{t(view.final.band != null ? "The student has: band {band} · {score}%" : "The student has: {score}%", { band: view.final.band?.toFixed(1) ?? "", score: view.final.score ?? "—" })}
          {" "}<span className="font-normal text-muted-foreground">({t(RELEASED[view.release.kind] ?? "released")})</span></p>
      )}
      {note && <p className="mt-1 text-[#9A5B1E]">{t(note)}</p>}
      {live && <p className="mt-1 text-muted-foreground">{t("You can mark it yourself now; the student then gets your mark.")}</p>}
      {msg?.error && <p className="mt-2 text-[#B4483D]">{t(msg.error)}</p>}
      {msg?.ok && <p className="mt-2 text-[#3F6B4A]">{msg.ok}</p>}
      {a && a.flags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {a.flags.map((f) => <span key={f} className="rounded-[7px] bg-[#FBEEDC] px-2 py-0.5 text-[11.5px] text-[#9A5B1E]">{t(FLAG_LABEL[f] ?? f)}</span>)}
        </p>
      )}
      {a && <p className="mt-1.5 text-[11.5px] text-[#9A5B1E]">{t(a.band != null ? ESTIMATE_NOTE : SCORE_NOTE_STAFF)}{Object.values(a.items).some((i) => i.scale === "level") && ` ${t(LEVEL_NOTE, { level: level ?? "" })}`}</p>}
      {a?.exam && <div className="mt-2"><ExamEstimateView e={a.exam} t={t} note={false} /></div>}
      {kinds.some((k) => k.guessed) && course !== "general" && <p className="mt-1 text-[11.5px] text-muted-foreground">{t("Some task types were guessed from the question. Set the task type on the question to be sure the right criteria are used.")}</p>}
      {kinds.some((k) => k.task === "writing_academic_t1") && !material && !Object.values(a?.items ?? {}).some((i) => i.visual) && <p className="mt-1 text-[11.5px] text-[#9A5B1E]">{t("The AI had no chart or table data, so check the figures in the Task 1 report yourself.")}</p>}
      {a && released && <p className="mt-1 text-muted-foreground">{view.release!.kind === "auto" ? t("Released automatically. Save a new mark below to override it.") : t("Released. Save a new mark below to override it.")}</p>}
      {a && !a.redacted && Object.entries(a.items).map(([id, raw]) => [id, raw, !banded(id) ? asScores(raw) : raw.type === "speak" && spokenPart ? { ...raw, band: undefined, percent: undefined } : raw] as const).map(([id, raw, it]) => (
        <details key={id} className="mt-2 rounded-[8px] bg-white/70 px-2 py-1" open={Object.keys(a.items).length === 1}>
          <summary className="cursor-pointer font-medium">{prompt(id).slice(0, 80)} · {itemMark(it, t)}</summary>
          {tasks[id] && <p className="mt-1 text-[11.5px] text-muted-foreground">{course === "general" ? t("General English") : t(TASK_LABEL[tasks[id].task])}{course !== "general" && tasks[id].guessed ? ` (${t("guessed")})` : ""}</p>}
          <ul className="mt-1 space-y-0.5">
            {(it.criteria ?? []).map((c) => <li key={c.name}><span className="font-medium">{t(c.name)} {criterionMark(c)}</span>{c.comment ? ` · ${c.comment}` : ""}</li>)}
          </ul>
          {(it.corrections ?? []).length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {it.corrections!.map((c, i) => <li key={i}><s className="text-[#B4483D]">{c.original}</s> → <span className="text-[#3F6B4A]">{c.better}</span>{c.why ? <span className="text-muted-foreground"> · {c.why}</span> : null}</li>)}
            </ul>
          )}
          {raw.visual && (
            <div className="mt-1 rounded-[7px] bg-[#EEF3F8] px-2 py-1">
              <p><span className="font-medium">{t("What the AI read in the picture:")}</span> {raw.visual.shows}</p>
              <ul className="ml-4 list-disc text-muted-foreground">{raw.visual.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
              {raw.visual.wrong.map((w, i) => <p key={i} className="text-[#9A5B1E]">{t("Does not match the picture:")} “{w.quote}” · {w.picture}</p>)}
            </div>
          )}
          {it.transcript && <p className="mt-1 whitespace-pre-line text-muted-foreground">{t("What the AI heard:")} {it.transcript}</p>}
        </details>
      ))}
      {a?.made.release && (
        <p className="mt-2 break-words text-[11px] text-muted-foreground">
          {[...(a.made.rubrics.length ? a.made.rubrics : [t("no rubric recorded")]), a.made.release.prompt, a.made.release.scoring, ...(a.exam?.policy ? [a.exam.policy] : [])].join(" · ")}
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
