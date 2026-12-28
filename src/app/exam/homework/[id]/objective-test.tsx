"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Volume2 } from "lucide-react";
import { Media } from "@/components/homework/media";
import { AnswerInput } from "@/components/questions/answer-input";
import { buttonPrimary, cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { playedTo } from "@/lib/exams";
import { createPlayer, durationsOf, type Player } from "@/lib/listening-player";
import { blocksOf, isAnswered } from "@/lib/questions";
import { startTest, type TestState } from "../actions";
import { useTestSaving } from "./saving";
import { Finished, localDeadline, Panel, Shell, useCountdown, useLeaveWarning } from "./shell";

const tab = (on: boolean) => cn("min-h-10 rounded-[10px] border px-3.5 py-1.5 text-[13px] font-medium", on ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 bg-[#FCF8F4]");

/**
 * A whole Reading or Listening test as homework (0101): the clock is the
 * server's, answers save by themselves and the database marks them. Unlike a
 * mock it may be done on a phone and nothing happens when the page is left;
 * the time and the recording go on, though.
 */
export function ObjectiveTest({ homeworkId, title, started, exam, minutes }: { homeworkId: string; title: string; started: boolean; exam: "reading" | "listening"; minutes: number }) {
  const t = useT();
  const listening = exam === "listening";
  const [phase, setPhase] = useState<"intro" | "starting" | "running" | "done">("intro");
  const [test, setTest] = useState<TestState>();
  const [deadline, setDeadline] = useState<number | null>(null);
  const [late, setLate] = useState(false);
  const [part, setPart] = useState(0);
  const [side, setSide] = useState<"text" | "questions">("text");   // phones show one at a time
  const [confirm, setConfirm] = useState(false);
  const [track, setTrack] = useState(-1);   // the part being played; the number of parts when all are over
  const [tap, setTap] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const player = useRef<Player | null>(null);
  useLeaveWarning(phase === "running");
  const work = useTestSaving({ homeworkId, running: phase === "running", deadline, onDone: (l) => { player.current?.pause(); setLate(l); setPhase("done"); } });
  useEffect(() => () => player.current?.pause(), []);
  useEffect(() => { player.current?.setVolume(volume); }, [volume]);

  const sections = useMemo(() => {
    const byId = new Map((test?.questions ?? []).map((q) => [q.id, q]));
    const list = (test?.sections ?? []).map((s) => ({ ...s, qs: s.questions.flatMap((id) => byId.get(id) ?? []) }));
    return list.map((s, i) => ({ ...s, start: 1 + list.slice(0, i).reduce((n, x) => n + x.qs.length, 0) }));
  }, [test]);
  const all = sections.flatMap((s) => s.qs);
  const answered = all.filter((q) => isAnswered(q, work.answers[q.id])).length;
  const left = useCountdown(phase === "running" ? deadline : null);

  const begin = async () => {
    setPhase("starting"); work.setError(undefined);
    const r = await startTest(homeworkId).catch(() => ({ error: "Could not start the test." }) as Awaited<ReturnType<typeof startTest>>);
    if (!r.test) { work.setError(r.error); setPhase("intro"); return; }
    if (r.test.status !== "in_progress") { setLate(true); setPhase("done"); return; }
    const x = r.test, end = localDeadline(x.deadline_at, x.server_now);
    work.load(x.answers); setTest(x); setDeadline(end); setPhase("running");
    if (!listening) return;
    const parts = (x.sections ?? []).map((s) => ({ audio: x.audio?.[s.id] }));
    const p = createPlayer(parts, { track: (i) => { setTrack(i); setPart(i); }, finished: () => setTrack(parts.length), blocked: setTap });
    p.setVolume(volume);
    player.current = p;
    // opened again: from where the recording would be now
    const elapsed = (Date.parse(x.server_now) - Date.parse(x.started_at)) / 1000;
    if (elapsed < 5) return void p.play(0);
    const t0 = Date.now(), at = playedTo(await durationsOf(parts), elapsed + (Date.now() - t0) / 1000);
    if (at) void p.play(at.part, at.at); else setTrack(parts.length);
  };

  if (phase === "done") return <Finished homeworkId={homeworkId} title={title} late={late} />;
  if (phase !== "running") {
    return (
      <Shell title={title}>
        <Panel>
          <h1 className="text-[20px] font-semibold">{title}</h1>
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px]">
            {listening ? <>
              <li>{t("Four parts and 40 questions, {n} minutes with the time to check your answers.", { n: minutes })}</li>
              <li>{t("You hear each part once. The recording cannot be paused or played again.")}</li>
              <li>{t("Use headphones and check the volume before you start.")}</li>
            </> : <li>{t("Three passages and 40 questions in {n} minutes. There is no extra time to copy answers.", { n: minutes })}</li>}
            <li>{t("The clock starts when you press Start and does not stop, even if you close the page.")}</li>
            <li>{t("Your answers are saved as you go and handed in when the time ends.")}</li>
          </ul>
          {work.error && <p role="alert" className="text-[13px] text-[#B4483D]">{t(work.error)}</p>}
          <button type="button" onClick={begin} disabled={phase === "starting"} className={buttonPrimary}>
            {phase === "starting" && <Loader2 className="h-4 w-4 animate-spin" />} {t(started ? "Continue the test" : "Start the test")}
          </button>
        </Panel>
      </Shell>
    );
  }

  const s = sections[part];
  const name = (i: number) => t(listening ? "Part {n}" : "Passage {n}", { n: i + 1 });
  const go = (i: number, side: "text" | "questions" = "text") => { setPart(i); setSide(side); window.scrollTo({ top: 0 }); };
  return (
    <Shell title={title} deadline={deadline} wide status={t(work.saved ? "Saved" : "Saving…")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {sections.map((x, i) => (
            <button key={x.id} type="button" role="tab" aria-selected={i === part} onClick={() => go(i)} className={tab(i === part)}>
              {name(i)} · {x.qs.filter((q) => isAnswered(q, work.answers[q.id])).length}/{x.qs.length}
            </button>
          ))}
        </div>
        {confirm ? (
          <span className="flex flex-wrap items-center gap-2 text-[12.5px]">
            {answered < all.length && <span className="text-[#9A5B1E]">{t("{n} of {m} questions have no answer.", { n: all.length - answered, m: all.length })}</span>}
            {t("Hand in now? You can't change your answers after this.")}
            <button type="button" onClick={() => setConfirm(false)} className="h-10 rounded-[11px] border border-border/80 px-3.5 font-medium">{t("Go on")}</button>
            <button type="button" disabled={work.submitting} className={buttonPrimary} onClick={() => void work.handIn()}>
              {work.submitting && <Loader2 className="h-4 w-4 animate-spin" />} {t("Hand in")}
            </button>
          </span>
        ) : <button type="button" onClick={() => setConfirm(true)} className={buttonPrimary}>{t("Hand in")}</button>}
      </div>
      {work.error && <p role="alert" className="mb-3 rounded-[10px] bg-[#F8E1DE] px-3 py-2 text-[13px] text-[#B4483D]">{t(work.error)}</p>}
      {left <= 300 && <p className="mb-3 text-[12.5px] text-[#9A5B1E]">{t("Less than 5 minutes left. The test hands itself in.")}</p>}
      {listening && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[12px] border border-border/70 bg-[#FCF8F4] px-4 py-2.5 text-[13px]" role="status">
          <Volume2 className="h-4 w-4" aria-hidden />
          <span className="flex-1">{track >= sections.length ? t("The recording has finished. Check your answers.") : track < 0 ? t("The recording is starting…") : t("Playing: {part}", { part: name(track) })}</span>
          <input type="range" min={0} max={1} step={0.05} value={volume} aria-label={t("Volume")} onChange={(e) => setVolume(Number(e.target.value))} className="w-28 accent-[#12392B]" />
          {tap && track < sections.length && <button type="button" onClick={() => void player.current?.retry()} className={buttonPrimary}>{t("Play the recording")}</button>}
        </div>
      )}
      {!listening && (
        <div className="mb-3 flex gap-2 lg:hidden">
          <button type="button" aria-pressed={side === "text"} onClick={() => setSide("text")} className={tab(side === "text")}>{t("Text")}</button>
          <button type="button" aria-pressed={side === "questions"} onClick={() => setSide("questions")} className={tab(side === "questions")}>{t("Questions")}</button>
        </div>
      )}
      <div key={s.id} className={cn("grid items-start gap-4", !listening && "lg:grid-cols-2")}>
        {!listening && (
          <div className={cn("lg:sticky lg:top-[72px] lg:block lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto", side !== "text" && "hidden")}>
            <Panel><h2 className="text-[17px] font-semibold">{s.title}</h2><div className="library-prose whitespace-pre-line">{s.passage}</div></Panel>
          </div>
        )}
        <div className={cn("space-y-4 lg:block", listening && "mx-auto w-full max-w-3xl", !listening && side !== "questions" && "hidden")}>
          {listening && s.title && <h2 className="text-[17px] font-semibold">{s.title}</h2>}
          {blocksOf(s.qs, test?.groups, s.start).map((b, bi) => (
            <Panel key={bi}>
              <p className="text-[13px] font-semibold">{b.items.length > 1 ? t("Questions {a}–{b}", { a: b.items[0].n, b: b.items[b.items.length - 1].n }) : t("Question {n}", { n: b.items[0].n })}</p>
              {b.group && <div>{b.group.instructions && <p className="whitespace-pre-line text-[13px]">{b.group.instructions}</p>}<Media of={b.group} t={t} /></div>}
              {b.items.map(({ q, n }) => (
                <fieldset key={q.id} className="border-t border-border/50 pt-3">
                  <legend className="sr-only">{t("Question {n}", { n })}</legend>
                  <p className="whitespace-pre-line text-[14px] font-medium leading-snug">{n}.{q.type === "gap" ? "" : ` ${q.prompt}`}</p>
                  <Media of={q} t={t} />
                  <AnswerInput q={q} groups={test?.groups} value={work.answers[q.id]} onChange={(v) => work.write(q.id, v)} />
                </fieldset>
              ))}
            </Panel>
          ))}
          {part < sections.length - 1 && <button type="button" onClick={() => go(part + 1)} className="h-11 w-full rounded-[11px] border border-border/80 bg-[#FCF8F4] text-[13px] font-medium">{t("Next: {part}", { part: name(part + 1) })}</button>}
        </div>
      </div>
    </Shell>
  );
}
