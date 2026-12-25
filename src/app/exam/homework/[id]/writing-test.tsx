"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { TaskFigure } from "@/components/questions/figure";
import { buttonPrimary, cn, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import type { Question } from "@/lib/questions";
import { saveTest, startTest } from "../actions";
import { Finished, localDeadline, Panel, Shell, useCountdown, useLeaveWarning } from "./shell";

const SAVE_EVERY_MS = 3000;
/** Handed in this long before the server's deadline, so the last words are still accepted. */
const EARLY_MS = 4000;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Task 1 and Task 2 with one 60-minute clock. Saves by itself; the database decides when time is up. */
export function WritingTest({ homeworkId, title, started }: { homeworkId: string; title: string; started: boolean }) {
  const t = useT();
  const [phase, setPhase] = useState<"intro" | "starting" | "running" | "done">("intro");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [task, setTask] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [late, setLate] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const latest = useRef<Record<string, string>>({});
  const stored = useRef<Record<string, string>>({});   // what the server has
  const busy = useRef(false);
  useLeaveWarning(phase === "running");

  const send = useCallback(async (submit: boolean) => {
    if (busy.current) return false;
    busy.current = true;
    const now = latest.current;
    try {
      const r = await saveTest(homeworkId, now, submit);
      if (!r.test) { setError(r.error); return false; }
      setError(undefined);
      stored.current = now;
      setSaved(latest.current === now);
      if (r.test.status !== "in_progress") { setLate(!!r.test.late); setPhase("done"); }
      return true;
    } catch {
      setError("Not saved. Check your connection; the test keeps trying.");
      return false;
    } finally { busy.current = false; }
  }, [homeworkId]);

  // saves what changed every few seconds (and so tries again after a failure), and hands in at the end
  useEffect(() => {
    if (phase !== "running" || deadline == null) return;
    const id = setInterval(() => {
      if (Date.now() >= deadline - EARLY_MS) void send(true);
      else if (latest.current !== stored.current) void send(false);
    }, SAVE_EVERY_MS);
    const last = setTimeout(() => void send(true), Math.max(0, deadline - EARLY_MS - Date.now()));
    return () => { clearInterval(id); clearTimeout(last); };
  }, [phase, deadline, send]);

  const begin = async () => {
    setPhase("starting"); setError(undefined);
    const r = await startTest(homeworkId).catch(() => ({ error: "Could not start the test." }) as Awaited<ReturnType<typeof startTest>>);
    if (!r.test) { setError(r.error); setPhase("intro"); return; }
    if (r.test.status !== "in_progress") { setLate(true); setPhase("done"); return; }
    setQuestions(r.test.questions ?? []);
    setAnswers(r.test.answers); latest.current = r.test.answers; stored.current = r.test.answers;
    setDeadline(localDeadline(r.test.deadline_at, r.test.server_now));
    setPhase("running");
  };
  const write = (id: string, v: string) => { const next = { ...latest.current, [id]: v }; latest.current = next; setAnswers(next); setSaved(false); };
  const left = useCountdown(phase === "running" ? deadline : null);

  if (phase === "done") return <Finished homeworkId={homeworkId} title={title} late={late} />;
  if (phase !== "running") {
    return (
      <Shell title={title}>
        <Panel>
          <h1 className="text-[20px] font-semibold">{title}</h1>
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px]">
            <li>{t("Two tasks, 60 minutes together. Plan about 20 minutes for Task 1 and 40 for Task 2.")}</li>
            <li>{t("Task 1: at least 150 words. Task 2: at least 250 words. Task 2 counts twice as much.")}</li>
            <li>{t("The clock starts when you press Start and does not stop, even if you close the page.")}</li>
            <li>{t("Your writing is saved as you go and handed in when the time ends.")}</li>
          </ul>
          {error && <p role="alert" className="text-[13px] text-[#B4483D]">{t(error)}</p>}
          <button type="button" onClick={begin} disabled={phase === "starting"} className={buttonPrimary}>
            {phase === "starting" && <Loader2 className="h-4 w-4 animate-spin" />} {t(started ? "Continue the test" : "Start the test")}
          </button>
        </Panel>
      </Shell>
    );
  }

  const q = questions[task];
  const count = words(answers[q.id] ?? "");
  const least = task === 0 ? 150 : 250;
  return (
    <Shell title={title} deadline={deadline} wide status={t(saved ? "Saved" : "Saving…")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist">
          {questions.map((x, i) => (
            <button key={x.id} type="button" role="tab" aria-selected={i === task} onClick={() => setTask(i)}
              className={cn("rounded-[10px] border px-4 py-2 text-[13px] font-medium", i === task ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 bg-[#FCF8F4]")}>
              {t("Task {n}", { n: i + 1 })} · {t("{n} words", { n: words(answers[x.id] ?? "") })}
            </button>
          ))}
        </div>
        {confirm ? (
          <span className="flex items-center gap-2 text-[12.5px]">
            {t("Hand in both tasks now? You can't change them after this.")}
            <button type="button" onClick={() => setConfirm(false)} className="h-10 rounded-[11px] border border-border/80 px-3.5 font-medium">{t("Keep writing")}</button>
            <button type="button" disabled={submitting} className={buttonPrimary}
              onClick={async () => { setSubmitting(true); for (let i = 0; i < 20 && busy.current; i++) await new Promise((r) => setTimeout(r, 200)); await send(true); setSubmitting(false); }}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />} {t("Hand in")}
            </button>
          </span>
        ) : <button type="button" onClick={() => setConfirm(true)} className={buttonPrimary}>{t("Hand in")}</button>}
      </div>
      {error && <p role="alert" className="mb-3 rounded-[10px] bg-[#F8E1DE] px-3 py-2 text-[13px] text-[#B4483D]">{t(error)}</p>}
      {left <= 300 && <p className="mb-3 text-[12.5px] text-[#9A5B1E]">{t("Less than 5 minutes left. The test hands itself in.")}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <p className="whitespace-pre-line text-[14px] leading-relaxed">{q.prompt}</p>
          {q.data && <TaskFigure figure={q.data} t={t} />}
        </Panel>
        <div>
          <textarea key={q.id} value={answers[q.id] ?? ""} onChange={(e) => write(q.id, e.target.value)} maxLength={20000} aria-label={t("Task {n}", { n: task + 1 })}
            spellCheck={false} autoCorrect="off" autoCapitalize="off" className={cn(inputClass, "h-[60vh] min-h-[320px] resize-y py-3 text-[14.5px] leading-relaxed")} />
          <p className={cn("mt-1 text-right text-[12px]", count < least ? "text-[#9A5B1E]" : "text-muted-foreground")}>{t("{n} words", { n: count })} · {t("at least {n}", { n: least })}</p>
        </div>
      </div>
    </Shell>
  );
}
