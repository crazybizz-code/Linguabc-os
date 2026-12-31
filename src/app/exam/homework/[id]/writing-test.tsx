"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Media } from "@/components/homework/media";
import { buttonPrimary, cn, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { isWhole, testMinutes } from "@/lib/exams";
import type { Question } from "@/lib/questions";
import { startTest } from "../actions";
import { useTestSaving } from "./saving";
import { Finished, localDeadline, Panel, Shell, useCountdown, useLeaveWarning } from "./shell";

const words = (s: unknown) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;

/** Task 1 and Task 2 with one 60-minute clock, or one of them (0101). Saves by itself; the database decides when time is up. */
export function WritingTest({ homeworkId, title, started, parts }: { homeworkId: string; title: string; started: boolean; parts?: string[] | null }) {
  const t = useT();
  const [phase, setPhase] = useState<"intro" | "starting" | "running" | "done">("intro");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [task, setTask] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [late, setLate] = useState(false);
  useLeaveWarning(phase === "running");
  const { answers, error, setError, saved, submitting, load, write, handIn } = useTestSaving({ homeworkId, running: phase === "running", deadline, onDone: (l) => { setLate(l); setPhase("done"); } });

  const begin = async () => {
    setPhase("starting"); setError(undefined);
    const r = await startTest(homeworkId).catch(() => ({ error: "Could not start the test." }) as Awaited<ReturnType<typeof startTest>>);
    if (!r.test) { setError(r.error); setPhase("intro"); return; }
    if (r.test.status !== "in_progress") { setLate(true); setPhase("done"); return; }
    setQuestions(r.test.questions ?? []);
    load(r.test.answers);
    setDeadline(localDeadline(r.test.deadline_at, r.test.server_now));
    setPhase("running");
  };
  const left = useCountdown(phase === "running" ? deadline : null);

  if (phase === "done") return <Finished homeworkId={homeworkId} title={title} late={late} />;
  if (phase !== "running") {
    return (
      <Shell title={title}>
        <Panel>
          <h1 className="text-[20px] font-semibold">{title}</h1>
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px]">
            {isWhole("writing", parts) ? <>
              <li>{t("Two tasks, 60 minutes together. Plan about 20 minutes for Task 1 and 40 for Task 2.")}</li>
              <li>{t("Task 1: at least 150 words. Task 2: at least 250 words. Task 2 counts twice as much.")}</li>
            </> : <li>{t("One task, {n} minutes, at least {w} words.", { n: testMinutes("writing", parts), w: parts![0] === "writing_t2" ? 250 : 150 })}</li>}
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
  const count = words(answers[q.id]);
  const least = q.task === "writing_t2" ? 250 : 150;
  return (
    <Shell title={title} deadline={deadline} wide status={t(saved ? "Saved" : "Saving…")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {questions.length > 1 && questions.map((x, i) => (
            <button key={x.id} type="button" role="tab" aria-selected={i === task} onClick={() => setTask(i)}
              className={cn("rounded-[10px] border px-4 py-2 text-[13px] font-medium", i === task ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 bg-[#FCF8F4]")}>
              {t("Task {n}", { n: i + 1 })} · {t("{n} words", { n: words(answers[x.id]) })}
            </button>
          ))}
        </div>
        {confirm ? (
          <span className="flex flex-wrap items-center gap-2 text-[12.5px]">
            {t(questions.length > 1 ? "Hand in both tasks now? You can't change them after this." : "Hand in now? You can't change your answers after this.")}
            <button type="button" onClick={() => setConfirm(false)} className="h-10 rounded-[11px] border border-border/80 px-3.5 font-medium">{t("Keep writing")}</button>
            <button type="button" disabled={submitting} className={buttonPrimary}
              onClick={() => void handIn()}>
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
          <Media of={q} t={t} />
        </Panel>
        <div>
          <textarea key={q.id} value={String(answers[q.id] ?? "")} onChange={(e) => write(q.id, e.target.value)} maxLength={20000} aria-label={t("Task {n}", { n: task + 1 })}
            spellCheck={false} autoCorrect="off" autoCapitalize="off" className={cn(inputClass, "h-[60vh] min-h-[320px] resize-y py-3 text-[14.5px] leading-relaxed")} />
          <p className={cn("mt-1 text-right text-[12px]", count < least ? "text-[#9A5B1E]" : "text-muted-foreground")}>{t("{n} words", { n: count })} · {t("at least {n}", { n: least })}</p>
        </div>
      </div>
    </Shell>
  );
}
