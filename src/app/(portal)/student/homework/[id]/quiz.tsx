"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { buttonPrimary } from "@/components/ui/primitives";
import { AnswerInput } from "@/components/questions/answer-input";
import { Media } from "@/components/homework/media";
import { SpeakRecorder } from "@/components/questions/speak-recorder";
import { blocksOf, isAnswered, type Answers, type Question, type QuestionGroup } from "@/lib/questions";
import { saveHomework } from "../../../actions";
import { useT } from "@/i18n/client";

/** Written this long after the last change, so a closed page or an empty battery loses seconds, not an essay. */
const SAVE_AFTER_MS = 3000;

export function Quiz({
  homeworkId, centerId, studentId, questions, groups, initial, revision,
}: {
  homeworkId: string;
  centerId: string;
  studentId: string;
  questions: Question[];
  groups?: QuestionGroup[];
  initial: Answers;
  /** The version of the questions on this page (assignments.revision). */
  revision?: number;
}) {
  const [answers, setAnswers] = useState<Answers>(initial);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const t = useT();
  const [pending, start] = useTransition();
  const router = useRouter();

  // Saves by itself: a moment after a change, when the student leaves the page, and again after a lost connection.
  const latest = useRef(answers), stored = useRef(answers), closed = useRef(false), saving = useRef(false);
  const [auto, setAuto] = useState<"idle" | "waiting" | "saved" | "failed">("idle");
  const keep = useCallback(async () => {
    if (closed.current || saving.current || latest.current === stored.current) return;
    saving.current = true;
    const now = latest.current;
    const r = await saveHomework(homeworkId, now, false, revision, true).catch(() => ({ error: "" }));
    saving.current = false;
    if (closed.current) return;
    if (!r.error && !("error" in r)) { stored.current = now; setAuto(latest.current === now ? "saved" : "waiting"); }
    else { setAuto("failed"); if (r.error && !/^Could not save/.test(r.error)) { closed.current = true; setMsg({ error: r.error }); } }
  }, [homeworkId, revision]);
  useEffect(() => {
    if (latest.current === stored.current) return;
    const id = setInterval(() => void keep(), SAVE_AFTER_MS);
    return () => clearInterval(id);
  }, [answers, keep]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") void keep(); };
    const warn = (e: BeforeUnloadEvent) => { if (!closed.current && latest.current !== stored.current) e.preventDefault(); };
    document.addEventListener("visibilitychange", hide); window.addEventListener("beforeunload", warn);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("beforeunload", warn); };
  }, [keep]);

  const answered = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  const set = (id: string, v: Answers[string]) => {
    setMsg({});
    setConfirm(false);
    latest.current = { ...latest.current, [id]: v };
    setAnswers(latest.current);
    setAuto("waiting");
  };
  // a new recording is saved straight away, so it is not lost if the page closes
  const recorded = (id: string, path: string) => {
    set(id, path);
    const next = latest.current;
    start(async () => {
      const r = await saveHomework(homeworkId, next, false, revision, true).catch(() => ({ error: "Could not save. Please try again." }));
      if ("ok" in r) { stored.current = next; setAuto(latest.current === next ? "saved" : "waiting"); }
      setMsg(r.error ? { error: r.error } : { ok: "Recording saved" });
    });
  };
  const save = (submit: boolean) =>
    start(async () => {
      setMsg({});
      const now = latest.current;
      if (submit) closed.current = true;   // nothing is saved behind a submission
      const r = await saveHomework(homeworkId, now, submit, revision).catch(() => ({ error: "Could not save. Check your connection and try again." }));
      if (r.error) { closed.current = false; setMsg({ error: r.error }); }
      else {
        stored.current = now; setAuto("saved");
        setMsg({ ok: submit ? t("Submitted") : t("Progress saved") });
        setConfirm(false);
        router.refresh();
      }
    });

  return (
    <div className="space-y-4">
      {blocksOf(questions, groups).map((block, bi) => {
        return (
          <div key={bi} className="space-y-3">
            {(block.group?.instructions || block.group?.image || block.group?.data) && (
              <div className="rounded-[14px] border border-border/70 bg-[#F5ECE8]/80 px-4 py-3">
                {block.group.instructions && <p className="text-[13px] font-medium text-[#17211D]">{block.group.instructions}</p>}
                <Media of={block.group} t={t} />
              </div>
            )}

            {block.items.map(({ q, n }) => (
              <fieldset key={q.id} className="rounded-[16px] border border-border/70 bg-[#FCF8F4] p-4">
                <legend className="sr-only">Question {n}</legend>
                <p className="whitespace-pre-line text-[14px] font-medium leading-snug">
                  {n}.{q.type === "gap" ? "" : ` ${q.prompt}`}
                </p>
                <Media of={q} t={t} />
                {q.type === "speak" ? (
                  <SpeakRecorder centerId={centerId} homeworkId={homeworkId} studentId={studentId} questionId={q.id}
                    maxSeconds={q.max_seconds} value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : undefined}
                    onRecorded={(path) => recorded(q.id, path)} disabled={pending} />
                ) : (
                  <AnswerInput q={q} groups={groups} value={answers[q.id]} onChange={(v) => set(q.id, v)} />
                )}
                {q.type === "open" && typeof answers[q.id] === "string" && (
                  <p className="mt-1 text-right text-[11px] text-muted-foreground">
                    {(answers[q.id] as string).trim().split(/\s+/).filter(Boolean).length} words
                  </p>
                )}
              </fieldset>
            ))}
          </div>
        );
      })}

      <div className="sticky bottom-[calc(var(--tabbar)+0.5rem)] lg:bottom-20 z-[5] rounded-[16px] border border-border/70 bg-[#FCF8F4]/95 p-3 shadow-[0_4px_16px_rgba(23,33,29,0.06)] backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-muted-foreground">{answered} of {questions.length} answered
            {auto !== "idle" && <span role="status" className={auto === "failed" ? "block text-[#B4483D]" : "block"}>{t(auto === "saved" ? "Saved" : auto === "failed" ? "Not saved yet. Trying again…" : "Saving…")}</span>}</span>
          <div className="flex gap-2">
            <button type="button" disabled={pending} onClick={() => save(false)} className="h-10 rounded-[11px] border border-border/80 px-3.5 text-[13px] font-medium">
              {t("Save")}
            </button>
            {confirm ? (
              <button type="button" disabled={pending} onClick={() => save(true)} className={buttonPrimary}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />} {t("Confirm submit")}
              </button>
            ) : (
              <button type="button" disabled={pending || answered === 0} onClick={() => setConfirm(true)} className={buttonPrimary}>
                {t("Submit")}
              </button>
            )}
          </div>
        </div>
        {confirm && answered < questions.length && (
          <p className="mt-2 text-[12px] text-[#9A5B1E]">
            {t("{n} question(s) unanswered. You can't change answers after submitting.", { n: questions.length - answered })}
          </p>
        )}
        {confirm && answered === questions.length && (
          <p className="mt-2 text-[12px] text-muted-foreground">{t("You can't change answers after submitting.")}</p>
        )}
        {msg.error && <p className="mt-2 text-[12px] text-[#B4483D]">{t(msg.error)}</p>}
        {msg.ok && (
          <p className="mt-2 flex items-center gap-1 text-[12px] text-[#3F6B4A]">
            <Check className="h-3.5 w-3.5" />
            {msg.ok}
          </p>
        )}
      </div>
    </div>
  );
}
