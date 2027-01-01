"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Sparkles, Upload } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, buttonSecondary, Card, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { draftFromUpload, draftWithAI, generateAudio, saveDraft, type DraftResult } from "./actions";
import { COURSES, COURSE_LABEL, emptyQuestion, FOCUSES, type Course, type Draft, type DraftGroup, type DraftQuestion, type Focus } from "@/lib/ai/draft";
import { fromStarter, STARTERS } from "@/lib/ai/starters";
import { withCourse, withFocus, withoutGroupOption } from "@/lib/ai/draft-store";
import { QuestionEditor, questionProblem, TYPE_ORDER, typeLabel } from "./question-editor";
import type { QuestionType } from "@/lib/questions";
import { MAX_SCRIPT_CHARS, type Voice } from "@/lib/ai/script";
import { AudioPanel } from "@/components/questions/audio-panel";
import { useOnce } from "@/components/ai/use-once";
import type { Opened } from "@/lib/homework/open";
import { SaveBar } from "./save-bar";
import { FilesField, Materials, OwnAudio, type Studio } from "./materials";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const area = `${inputClass} h-auto py-2 leading-relaxed`;

function SkillLevel({ skill = "reading", level = "B1" }: { skill?: string; level?: string }) {
  const t = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <FieldLabel label={t("Course")}>
        <select name="course" defaultValue="general" className={inputClass}>{COURSES.map((c) => <option key={c} value={c}>{t(COURSE_LABEL[c])}</option>)}</select>
      </FieldLabel>
      <FieldLabel label={t("Skill")}>
        <select name="skill" defaultValue={skill} className={inputClass}>{FOCUSES.map((s) => <option key={s} value={s}>{t(cap(s))}</option>)}</select>
      </FieldLabel>
      <FieldLabel label={t("Level")}>
        <select name="level" defaultValue={level} className={inputClass}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
      </FieldLabel>
    </div>
  );
}

function Working({ label }: { label: string }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <Loader2 className="h-6 w-6 animate-spin text-[#12392B]" />
      <p className="text-[14px] font-medium">{label}</p>
    </Card>
  );
}

/** The same request was already answered today: the same draft, free. Another one is a choice. */
export function EarlierDraft({ busy, error, onAnother }: { busy: boolean; error?: string; onAnother: () => void }) {
  const t = useT();
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border/70 bg-[#FCF8F4] p-4 text-[13px]">
      <p>{t("You asked for exactly this in the last 24 hours, so here it is again. It was not paid for twice.")}{error && <span role="alert" className="block text-[#B4483D]">{error}</span>}</p>
      <button type="button" disabled={busy} onClick={onAnother} className={buttonSecondary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {t("Make a new one")}</button>
    </div>
  );
}

export function UploadFlow({ voices, studio }: { voices: Voice[]; studio: Studio }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>();
  const [asked, setAsked] = useState<FormData>();     // what this draft was made from
  const [earlier, setEarlier] = useState(false);      // it was made before, and given again
  const [round, setRound] = useState(0);
  const once = useOnce();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const send = (f: FormData) => start(async () => {
    setError(undefined);
    const r: DraftResult = await once((id) => { f.set("attempt", id); return draftFromUpload(f); });
    if (r.error) { setError(t(r.error)); return; }
    setDraft(r.draft); setAsked(f); setEarlier(Boolean(r.replayed)); setRound((n) => n + 1);
  });
  const another = asked && earlier ? <EarlierDraft busy={pending} error={error} onAnother={() => { asked.set("fresh", "1"); send(asked); }} /> : null;
  if (draft) return <div className="space-y-4">{another}<DraftEditor studio={studio} key={round} initial={draft} source="upload" voices={voices} onRestart={() => setDraft(undefined)} /></div>;
  if (pending) return <Working label={t("Reading your worksheet and preparing questions — this can take up to a minute.")} />;
  return (
    <Card className="max-w-2xl p-6">
      <form action={send} className="space-y-4">
        <FormError message={error} />
        <FieldLabel label={t("Worksheet")} hint={t("PDF, Word (.docx), text or a photo (PNG/JPG), up to 4 MB.")}>
          <input name="file" type="file" required accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
            className="block w-full rounded-[10px] border border-dashed border-border bg-white/50 p-4 text-[13px] file:mr-3 file:rounded-[8px] file:border-0 file:bg-[#12392B] file:px-3 file:py-1.5 file:text-[12.5px] file:text-white" />
        </FieldLabel>
        <SkillLevel />
        <p className="rounded-[10px] bg-[#F5ECE8] px-3.5 py-3 text-[12px] leading-relaxed text-muted-foreground">
          {t("The text and exercises are pulled out of your file and turned into questions. You check and edit everything before it is saved.")}
        </p>
        <div className="flex justify-end"><button className={buttonPrimary}><Upload className="h-4 w-4" /> {t("Extract questions")}</button></div>
      </form>
    </Card>
  );
}

export function AiFlow({ voices, studio }: { voices: Voice[]; studio: Studio }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>();
  const [asked, setAsked] = useState<FormData>();     // what this draft was made from
  const [earlier, setEarlier] = useState(false);      // it was made before, and given again
  const [round, setRound] = useState(0);
  const once = useOnce();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const send = (f: FormData) => start(async () => {
    setError(undefined);
    const r: DraftResult = await once((id) => { f.set("attempt", id); return draftWithAI(f); });
    if (r.error) { setError(t(r.error)); return; }
    setDraft(r.draft); setAsked(f); setEarlier(Boolean(r.replayed)); setRound((n) => n + 1);
  });
  const another = asked && earlier ? <EarlierDraft busy={pending} error={error} onAnother={() => { asked.set("fresh", "1"); send(asked); }} /> : null;
  if (draft) return <div className="space-y-4">{another}<DraftEditor studio={studio} key={round} initial={draft} source="ai" voices={voices} onRestart={() => setDraft(undefined)} /></div>;
  if (pending) return <Working label={t("Writing your assignment — this usually takes 10–30 seconds.")} />;
  return (
    <Card className="max-w-2xl p-6">
      <form action={send} className="space-y-4">
        <FormError message={error} />
        <SkillLevel />
        <FieldLabel label={t("Sub-skill or focus")} hint={t("e.g. Matching headings, past perfect, Task 2 opinion essay")}>
          <input name="focus" maxLength={300} className={inputClass} />
        </FieldLabel>
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <FieldLabel label={t("Topic")} hint={t("Optional")}><input name="topic" maxLength={200} placeholder={t("e.g. City transport")} className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Questions")}><input name="count" type="number" min={1} max={15} defaultValue={6} className={inputClass} /></FieldLabel>
        </div>
        <div className="flex justify-end"><button className={buttonPrimary}><Sparkles className="h-4 w-4" /> {t("Generate draft")}</button></div>
      </form>
    </Card>
  );
}

const blank = (): Draft => ({ title: "", skill: "reading", level: "B1", course: "general", passage: "", groups: [], questions: [emptyQuestion("q1", "mc")] });

/** The editor without AI: the teacher writes everything. Needs no AI plan and costs nothing. */
export function WriteFlow({ voices, studio, opened }: { voices: Voice[]; studio: Studio; opened?: Opened<Draft> }) {
  const [round, setRound] = useState(0);
  return <DraftEditor studio={studio} key={round} initial={opened?.draft ?? blank()} source={opened?.source ?? "upload"} heading={opened ? "Check the questions" : "Write your assignment"} voices={voices} opened={opened} onRestart={() => setRound(round + 1)} />;
}

function DraftEditor({ initial, source, heading = "Check the draft", voices, studio, opened, onRestart }: { studio: Studio; initial: Draft; source: "upload" | "ai"; heading?: string; voices: Voice[]; opened?: Opened<Draft>; onRestart: () => void }) {
  const t = useT();
  const [d, setD] = useState(initial);
  const [uploads, setUploads] = useState(0);

  const setQ = (i: number, patch: Partial<DraftQuestion>) =>
    setD((x) => ({ ...x, questions: x.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));
  const setGroup = (id: string, patch: Partial<DraftGroup>) =>
    setD((x) => ({ ...x, groups: x.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));

  const addQuestion = (type: QuestionType) =>
    setD((x) => {
      const q = emptyQuestion(`q${x.questions.length + 1}`, type);
      if (type !== "matching" && type !== "headings") return { ...x, questions: [...x.questions, q] };
      // Matching questions need a list; reuse the last one or start a new one.
      const last = x.groups[x.groups.length - 1];
      const group: DraftGroup = last ?? { id: `g${x.groups.length + 1}`, instructions: "", options: ["", "", ""] };
      return { ...x, groups: last ? x.groups : [...x.groups, group], questions: [...x.questions, { ...q, group: group.id }] };
    });

  const addStarter = (s: (typeof STARTERS)[number]) => setD((x) => ({ ...x, questions: [...x.questions, fromStarter(s, `q${x.questions.length + 1}`, x.level)] }));
  const setAudio = (audio_path?: string) => setD((x) => ({ ...x, audio_path }));
  /** The script and its recording: the whole text of listening homework, or a part of mixed homework. */
  const audio = (script: string) => <>
    <OwnAudio path={d.audio_path} onChange={setAudio} />
    {studio.noVoice ? <p className="text-[12px] text-muted-foreground">{t(studio.noVoice)}</p> : <AudioPanel script={script} audioPath={d.audio_path} voices={voices} record={generateAudio} onChange={setAudio} />}
  </>;

  const problems = d.questions.map((q) => questionProblem(q, d.groups));
  const firstProblem = problems.findIndex(Boolean);

  return (
    <Materials studio={studio} busy={(n) => setUploads((x) => x + n)}><div className="space-y-4">
      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">{t(heading)}</h2>
          <button type="button" onClick={onRestart} className="max-lg:min-h-9 text-[12.5px] text-muted-foreground underline">{t("Start again")}</button>
        </div>
        <FieldLabel label={t("Title")}>
          <input value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} className={inputClass} />
        </FieldLabel>
        <div className="grid gap-4 sm:grid-cols-3">
          <FieldLabel label={t("Course")}>
            <select value={d.course ?? "general"} onChange={(e) => setD(withCourse(d, e.target.value as Course))} className={inputClass}>
              {COURSES.map((c) => <option key={c} value={c}>{t(COURSE_LABEL[c])}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Skill")}>
            <select value={d.mixed ? "mixed" : d.skill} onChange={(e) => setD(withFocus(d, e.target.value as Focus))} className={inputClass}>
              {FOCUSES.map((x) => <option key={x} value={x}>{t(cap(x))}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Level")}>
            <select value={d.level} onChange={(e) => setD({ ...d, level: e.target.value as Draft["level"] })} className={inputClass}>
              {LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </FieldLabel>
        </div>
        {d.skill === "listening" && !d.mixed ? (
          <FieldLabel label={t("Listening script")} hint={t("Write one line per turn as \"Name: words\". Students hear the recording and see this script only together with the right answers.")}>
            <textarea value={d.passage} rows={10} maxLength={MAX_SCRIPT_CHARS} onChange={(e) => setD({ ...d, passage: e.target.value })} className={area} />
          </FieldLabel>
        ) : (
          <FieldLabel label={t("Text for students")} hint={t("Optional — the passage, dialogue or instructions students read first.")}>
            <textarea value={d.passage} rows={8} maxLength={30000} onChange={(e) => setD({ ...d, passage: e.target.value })} className={area} />
          </FieldLabel>
        )}
        {d.skill === "listening" && !d.mixed && audio(d.passage)}
        {d.mixed && (
          <details open={!!(d.script || d.audio_path)} className="rounded-[14px] border border-border/70 bg-white/40 px-4 py-3">
            <summary className="cursor-pointer text-[13px] font-medium">{t("Listening part (optional)")}</summary>
            <div className="mt-3 space-y-4">
              <FieldLabel label={t("Listening script")} hint={t("Write one line per turn as \"Name: words\". Students hear the recording and see this script only together with the right answers.")}>
                <textarea value={d.script ?? ""} rows={6} maxLength={MAX_SCRIPT_CHARS} onChange={(e) => setD({ ...d, script: e.target.value })} className={area} />
              </FieldLabel>
              {audio(d.script ?? "")}
            </div>
          </details>
        )}
        <FilesField files={d.files ?? []} onChange={(update) => setD((x) => ({ ...x, files: update(x.files ?? []) }))} />
      </Card>

      {d.questions.map((q, i) => (
        <QuestionEditor key={i} q={q} n={i + 1} groups={d.groups} course={d.course ?? "general"} level={d.level}
          onGroupOptionRemove={(g, k) => setD((x) => withoutGroupOption(x, g, k))}
          onChange={(patch) => setQ(i, patch)}
          onRemove={() => setD({ ...d, questions: d.questions.filter((_, j) => j !== i) })}
          onGroupChange={setGroup} />
      ))}

      <details className="rounded-[14px] border border-dashed border-border bg-white/40">
        <summary className="cursor-pointer px-4 py-3 text-[13px] font-medium text-[#3B4A42]">
          <Plus className="mr-1 inline h-4 w-4" /> {t("Add question")}
        </summary>
        <div className="flex flex-wrap gap-2 px-4 pb-4">
          {TYPE_ORDER.map((type) => (
            <button key={type} type="button" onClick={() => addQuestion(type)}
              className="h-9 rounded-[9px] border border-border/80 bg-[#FCF8F4] px-3 text-[12.5px] font-medium hover:bg-white">
              {t(typeLabel(type))}
            </button>
          ))}
        </div>
        <div className="border-t border-border/60 px-4 py-3">
          <p className="mb-2 text-[12px] text-muted-foreground">{t("Ready-made exercises: the instruction is written for you, at the level chosen above.")}</p>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <button key={s.label} type="button" onClick={() => addStarter(s)} data-starter={s.label}
                className="h-9 rounded-[9px] border border-border/80 bg-white/60 px-3 text-[12.5px] hover:bg-white">
                {t(s.label)}
              </button>
            ))}
          </div>
        </div>
      </details>

      <SaveBar busy={uploads > 0} draft={d} source={source} opened={opened} label={t("Save assignment")} ready={firstProblem < 0 && d.questions.length > 0}
        problem={firstProblem >= 0 ? `${t("Question {n}", { n: firstProblem + 1 })} ${t(problems[firstProblem]!)}` : null} save={(to) => saveDraft(d, source, to)} />
    </div></Materials>
  );
}
