"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, Volume2 } from "lucide-react";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { examinerLine, isWhole, PREP_SECONDS, testMinutes } from "@/lib/exams";
import type { Question } from "@/lib/questions";
import { clock, MIN_BYTES, openMicrophone, pickFormat, record, uploadTake } from "@/lib/recorder";
import { nextFollowup, saveTest, startTest, type TestState } from "../actions";
import { playClip, say, stopSaying } from "@/components/questions/say";
import { Finished, localDeadline, Panel, Shell, useCountdown, useLeaveWarning } from "./shell";

type Step =
  | { at: "thinking" } | { at: "asking" } | { at: "preparing"; until: number } | { at: "recording"; until: number }
  | { at: "saving" } | { at: "stopped"; error: string };
/** Nothing new starts this close to the end; what is saved is handed in. */
const LAST_MS = 10_000;
/** A little longer than the server gives the AI, for the way there and back. */
const FOLLOWUP_WAIT_MS = 8_000;
const PART: Record<string, string> = { speaking_p1: "Part 1", speaking_p2: "Part 2", speaking_p3: "Part 3" };
const secondary = "h-10 rounded-[11px] border border-border/80 bg-white/60 px-3.5 text-[13px] font-medium";

/**
 * The speaking test: the examiner asks (a recorded voice, the browser's
 * own, or the text), the answer is recorded by itself, uploaded and saved before the next
 * question. A saved answer is final (the database refuses another), so after
 * a reload the test goes on at the first question without one.
 */
export function SpeakingTest({ homeworkId, title, started, folder, parts }: { homeworkId: string; title: string; started: boolean; folder: string; parts?: string[] | null }) {
  const t = useT();
  const [phase, setPhase] = useState<"intro" | "ready" | "starting" | "running" | "done">("intro");
  const [error, setError] = useState<string>();
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [q, setQ] = useState<{ q: Question; n: number; of: number } | null>(null);
  const [step, setStep] = useState<Step>({ at: "asking" });
  const [shown, setShown] = useState(false);   // the question as text
  const [notes, setNotes] = useState("");
  const [late, setLate] = useState(false);
  const live = useRef(true);
  const next = useRef<() => void>(() => {});   // ends the current wait or recording
  const mic = useRef<MediaStream | null>(null);
  useLeaveWarning(phase === "running");

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; next.current(); stopSaying(); mic.current?.getTracks().forEach((x) => x.stop()); };
  }, []);

  const openMic = useCallback(async () => {
    if (!pickFormat()) throw new Error("This browser cannot record. Open the homework in Chrome or Safari.");
    if (mic.current?.getAudioTracks().some((x) => x.readyState === "live")) return mic.current;
    try { mic.current = await openMicrophone(); } catch { throw new Error("Allow the microphone for this site, then try again."); }
    setStream(mic.current);
    return mic.current;
  }, []);

  const check = async () => {
    setError(undefined);
    try { await openMic(); setPhase("ready"); } catch (e) { setError((e as Error).message); }
  };

  /** Waits, unless the student moves on first. */
  const wait = (ms: number) => new Promise<void>((resolve) => { const id = setTimeout(resolve, ms); next.current = () => { clearTimeout(id); resolve(); }; });
  /** Shows a problem and waits for "Try again". */
  const stopped = (message: string) => new Promise<void>((resolve) => { setStep({ at: "stopped", error: message }); next.current = resolve; });

  const finish = (test: TestState) => { mic.current?.getTracks().forEach((x) => x.stop()); setLate(!!test.late); setPhase("done"); };

  /** Saves until it works: the answer is kept in this page meanwhile. Null when the page was closed. */
  const store = async (answers: Record<string, string>, submit: boolean, spare?: string): Promise<TestState | null> => {
    while (live.current) {
      setStep({ at: "saving" });
      const r = await saveTest(homeworkId, answers, submit, spare).catch(() => ({ error: "Not saved. Check your connection." }) as Awaited<ReturnType<typeof saveTest>>);
      if (r.test) return r.test;
      await stopped(r.error ?? "Not saved. Check your connection.");
    }
    return null;
  };

  const run = async (test: TestState, end: number) => {
    const all = test.questions ?? [];
    for (let i = 0; i < all.length; i++) {
      let item = all[i];
      if (test.answers[item.id]) continue;
      // a follow-up about the last answer, if the AI has one in time; else the author's, which is always there
      let spare: string | undefined;
      if (item.followup && test.followups && !item.asked && Date.now() < end - 60_000) {
        setStep({ at: "thinking" });
        const f = await Promise.race([nextFollowup(homeworkId, item.id).catch(() => ({ prompt: undefined })), new Promise<{ prompt?: string }>((r) => setTimeout(r, FOLLOWUP_WAIT_MS, {}))]);
        if (!live.current) return;
        if (f.prompt) item = { ...item, prompt: f.prompt, asked: "ai" }; else spare = item.id;
      }
      let path: string | undefined;
      while (!path) {
        if (!live.current) return;
        if (Date.now() > end - LAST_MS) { const r = await store({}, true); if (r) finish(r); return; }
        setQ({ q: item, n: i + 1, of: all.length });
        setShown(item.task === "speaking_p2");
        setStep({ at: "asking" });
        // the examiner's recording; else this device's English voice; else the text is the question
        const clip = item.asked === "ai" ? undefined : test.clips?.[item.id];
        if (!(clip && live.current && (await playClip(clip)))) {
          if (!live.current) return;
          if (!(await say(examinerLine(item)))) setShown(true);
        }
        if (!live.current) return;
        if (item.task === "speaking_p2") {
          setNotes("");
          const ms = Math.max(0, Math.min(PREP_SECONDS * 1000, end - LAST_MS - Date.now()));
          setStep({ at: "preparing", until: Date.now() + ms });
          await wait(ms);
          if (!live.current) return;
        }
        let blob: Blob;
        const format = pickFormat()!;
        try {
          const { recorder, blob: take } = record(await openMic(), format[0]);
          const ms = Math.max(1000, Math.min((item.max_seconds ?? 120) * 1000, end - LAST_MS / 2 - Date.now()));
          setStep({ at: "recording", until: Date.now() + ms });
          await wait(ms);
          if (recorder.state !== "inactive") recorder.stop();
          blob = await take;
        } catch (e) {
          await stopped((e as Error).message || "Nothing was recorded. Check your microphone.");
          continue;
        }
        if (!live.current) return;
        if (blob.size < MIN_BYTES) { await stopped("Nothing was recorded. Check your microphone."); continue; }
        // the take stays here until it is uploaded
        while (!path && live.current) {
          setStep({ at: "saving" });
          const up = await uploadTake(folder, item.id, format[1], blob).catch(() => ({ path: undefined }));
          path = up.path;
          if (path) break;
          if (Date.now() > end) { const r = await store({}, true); if (r) finish(r); return; }
          await stopped("The answer is not uploaded yet. It is kept here: check your connection and try again.");
        }
      }
      const r = await store({ [item.id]: path }, i === all.length - 1, spare);
      if (!r) return;
      if (r.status !== "in_progress") return finish(r);
    }
    const r = await store({}, true);   // every answer was saved before, only the hand-in was missing
    if (r) finish(r);
  };

  const begin = async () => {
    setPhase("starting"); setError(undefined);
    const r = await startTest(homeworkId).catch(() => ({ error: "Could not start the test." }) as Awaited<ReturnType<typeof startTest>>);
    if (!r.test) { setError(r.error); setPhase("ready"); return; }
    if (r.test.status !== "in_progress") { finish({ ...r.test, late: true }); return; }
    const end = localDeadline(r.test.deadline_at, r.test.server_now);
    setDeadline(end);
    setPhase("running");
    void run(r.test, end);
  };

  const left = useCountdown(step.at === "recording" || step.at === "preparing" ? step.until : null);

  if (phase === "done") return <Finished homeworkId={homeworkId} title={title} late={late} />;
  if (phase !== "running" || !q) {
    return (
      <Shell title={title}>
        <Panel>
          <h1 className="text-[20px] font-semibold">{title}</h1>
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px]">
            {isWhole("speaking", parts) ? <li>{t("Three parts: short questions about you, a card to talk about, and a discussion. It takes about 15 minutes.")}</li> : <>
              {parts!.includes("speaking_p1") && <li>{t("Part 1: short questions about you.")}</li>}
              {parts!.includes("speaking_p2") && <li>{t("Part 2: a card to talk about. You have 1 minute to prepare and up to 2 minutes to talk.")}</li>}
              {parts!.includes("speaking_p3") && <li>{t("Part 3: a discussion with longer answers.")}</li>}
            </>}
            <li>{t("You hear each question. The recording starts by itself and stops when the time is up or you press \"Finish answer\".")}</li>
            <li>{t("Each answer is final: you cannot go back or record it again.")}</li>
            <li>{t("If the page closes, open the test again: saved answers stay and you go on with the next question. It closes {n} minutes after you start.", { n: testMinutes("speaking", parts) })}</li>
            <li>{t("Sit in a quiet room. Your teacher listens to the recordings, and the AI may too.")}</li>
          </ul>
          {error && <p role="alert" className="text-[13px] text-[#B4483D]">{t(error)}</p>}
          {phase === "intro" ? (
            <button type="button" onClick={check} className={buttonPrimary}><Mic className="h-4 w-4" /> {t("Check my microphone")}</button>
          ) : (
            <div className="space-y-4">
              {stream && <Meter stream={stream} />}
              <SoundCheck />
              <button type="button" onClick={begin} disabled={phase === "starting" || phase === "running"} className={buttonPrimary}>
                {phase !== "ready" && <Loader2 className="h-4 w-4 animate-spin" />} {t(started ? "Continue the test" : "Start the test")}
              </button>
            </div>
          )}
        </Panel>
      </Shell>
    );
  }

  const card = q.q.task === "speaking_p2";
  return (
    <Shell title={title} deadline={deadline} status={`${t(PART[q.q.task ?? ""] ?? "")} · ${q.n}/${q.of}`}>
      <Panel>
        <div aria-live="polite" className="min-h-[96px]">
          {step.at === "thinking" ? null : shown ? <p className={card ? "whitespace-pre-line rounded-[12px] border border-[#D9CFE8] bg-white p-4 text-[15px] leading-relaxed" : "text-[17px] font-medium leading-snug"}>{q.q.prompt}</p>
            : <button type="button" onClick={() => setShown(true)} className={secondary}>{t("Show the question")}</button>}
        </div>

        {step.at === "thinking" && <p className="flex items-center gap-2 text-[14px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t("The examiner is thinking of a question…")}</p>}
        {step.at === "asking" && <p className="flex items-center gap-2 text-[14px] text-[#3E6378]"><Volume2 className="h-4 w-4 animate-pulse" /> {t("The examiner is speaking…")}</p>}

        {step.at === "preparing" && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[14px]">{t("Prepare your answer")} <span role="timer" className="ml-1 text-[20px] font-semibold tabular-nums">{clock(left)}</span></p>
            <button type="button" onClick={() => next.current()} className={secondary}>{t("I am ready")}</button>
          </div>
        )}
        {card && (step.at === "preparing" || step.at === "recording") && (
          <label className="block text-[12.5px] font-medium">{t("Your notes (only you see them; they are not saved)")}
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} className={`${inputClass} mt-1 h-auto py-2`} />
          </label>
        )}

        {step.at === "recording" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[14px] font-medium text-[#B4483D]"><span className="h-3 w-3 animate-pulse rounded-full bg-[#B4483D]" aria-hidden />{t("Recording: speak now")}
                <span role="timer" className="ml-1 text-[20px] font-semibold tabular-nums">{clock(left)}</span></p>
              <button type="button" onClick={() => next.current()} className={`${buttonPrimary} shrink-0`}>{t("Finish answer")}</button>
            </div>
            {stream && <Meter stream={stream} quiet />}
          </div>
        )}

        {step.at === "saving" && <p className="flex items-center gap-2 text-[14px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t("Saving your answer…")}</p>}
        {step.at === "stopped" && (
          <div role="alert" className="space-y-3 rounded-[12px] bg-[#F8E1DE] p-4 text-[13.5px] text-[#B4483D]">
            <p>{t(step.error)}</p>
            <button type="button" onClick={() => next.current()} className={buttonPrimary}>{t("Try again")}</button>
          </div>
        )}
      </Panel>
    </Shell>
  );
}

function SoundCheck() {
  const t = useT();
  const [state, setState] = useState<"idle" | "playing" | "heard" | "none">("idle");
  return (
    <div className="flex flex-wrap items-center gap-3 text-[13px]">
      <button type="button" disabled={state === "playing"} className={secondary}
        onClick={async () => { setState("playing"); setState((await say("Good morning. This is how the examiner will sound.")) ? "heard" : "none"); }}>
        <span className="flex items-center gap-1.5"><Volume2 className="h-4 w-4" /> {t("Hear the examiner")}</span>
      </button>
      {state === "heard" && <span className="text-muted-foreground">{t("Nothing heard? Turn up the volume.")}</span>}
      {state === "none" && <span className="text-[#9A5B1E]">{t("This device has no English voice. The questions will be shown as text.")}</span>}
    </div>
  );
}

/** How loud the microphone hears the student. */
function Meter({ stream, quiet }: { stream: MediaStream; quiet?: boolean }) {
  const t = useT();
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  useEffect(() => {
    const ctx = new AudioContext();
    const a = ctx.createAnalyser();
    a.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(a);
    void ctx.resume();
    const buf = new Uint8Array(a.fftSize);
    const id = setInterval(() => {
      a.getByteTimeDomainData(buf);
      const loud = Math.min(1, Math.sqrt(buf.reduce((s, v) => s + ((v - 128) / 128) ** 2, 0) / buf.length) * 5);
      setLevel(loud);
      if (loud > 0.1) setHeard(true);
    }, 100);
    return () => { clearInterval(id); void ctx.close(); };
  }, [stream]);
  return (
    <div>
      <div className="h-2.5 overflow-hidden rounded-full bg-[#E8E1D8]" role="meter" aria-label={t("Microphone level")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
        <div className="h-full rounded-full bg-[#3F6B4A] transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
      </div>
      {!quiet && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t(heard ? "Your microphone works." : "Say something: the bar should move.")}</p>}
    </div>
  );
}
