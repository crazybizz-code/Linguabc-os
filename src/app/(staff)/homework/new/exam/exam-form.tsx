"use client";

import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, Card, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { LEVELS } from "@/lib/ai/draft";
import { blankExam, chosenParts, examProblem, hasPart, type ExamDraft, type ExamKind } from "@/lib/exams";
import { EarlierDraft } from "../drafting";
import { SaveBar } from "../save-bar";
import { FigureFields, Materials, PictureField, type Studio } from "../materials";
import type { Opened } from "@/lib/homework/open";
import { useOnce } from "@/components/ai/use-once";
import { draftExam, saveExamDraft } from "../actions";

const area = `${inputClass} h-auto py-2 leading-relaxed`;

/** Writes a test by hand, or starts from an AI draft; either way the author edits and saves these fields. */
export function ExamForm({ exam, blocked, studio, opened }: { exam: ExamKind; studio: Studio; blocked: string | null; opened?: Opened<ExamDraft> }) {
  const t = useT();
  const [d, setD] = useState<ExamDraft>(() => opened?.draft ?? blankExam(exam));
  const [ai, setAi] = useState(opened?.source === "ai");   // the text came from the AI (kept as the assignment's source)
  const [topic, setTopic] = useState("");
  const [uploads, setUploads] = useState(0);
  const once = useOnce();
  const [error, setError] = useState<string>();
  const [earlier, setEarlier] = useState(false);   // this draft was made before, and given again
  const [drafting, startDraft] = useTransition();
  const write = (fresh: boolean) => startDraft(async () => {
    setError(undefined);
    const r: { draft?: ExamDraft; replayed?: boolean; error?: string } = await once((id) => draftExam({ exam, kind: d.exam === "writing" ? d.kind : "academic", level: d.level, topic }, id, fresh));
    if (r.error || !r.draft) setError(t(r.error ?? "Something went wrong. Try again."));
    else { const next = r.draft; setD((x) => ({ ...next, ...(x.parts ? { parts: x.parts } : {}) }) as ExamDraft); setAi(true); setEarlier(Boolean(r.replayed)); }
  });
  const set = (patch: Record<string, string | number>) => setD((x) => ({ ...x, ...patch }) as ExamDraft);
  const toggle = (n: string, on: boolean) => setD((x) => {
    const all = x.exam === "speaking" ? ["1", "2", "3"] : ["1", "2"], now = all.filter((p) => (p === n ? on : hasPart(x, p)));
    return now.length ? { ...x, parts: chosenParts(x.exam, now) } as ExamDraft : x;   // at least one
  });
  const problem = examProblem(d);
  const seconds = (key: "seconds1" | "seconds3", value: number, options: number[]) => (
    <FieldLabel label={t("Time for each answer")}>
      <select value={value} onChange={(e) => set({ [key]: Number(e.target.value) })} className={inputClass}>
        {options.map((n) => <option key={n} value={n}>{t("{n} seconds", { n })}</option>)}
      </select>
    </FieldLabel>
  );

  return (
    <Materials studio={studio} busy={(n) => setUploads((x) => x + n)}><div className="max-w-3xl space-y-4">
      <Card className="space-y-3 p-5">
        <h2 className="text-[15px] font-semibold">{t("Draft with AI")}</h2>
        {blocked ? <p className="text-[12.5px] text-muted-foreground">{t(blocked)} {t("You can write the test yourself below.")}</p> : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <FieldLabel label={t("Topic")} hint={t("Optional")}><input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} className={inputClass} /></FieldLabel>
            </div>
            <button type="button" disabled={drafting} className={buttonPrimary} onClick={() => write(false)}>
              {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {t(drafting ? "Writing the test…" : "Write a draft")}
            </button>
          </div>
        )}
        {error && <p role="alert" className="text-[12.5px] text-[#B4483D]">{error}</p>}
        {earlier && <EarlierDraft busy={drafting} onAnother={() => write(true)} />}
        <p className="text-[12px] text-muted-foreground">{t("The draft replaces what is below. Check it before you save: you are responsible for the questions.")}</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <FieldLabel label={t("Title")}><input value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Level")}><select value={d.level} onChange={(e) => set({ level: e.target.value })} className={inputClass}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></FieldLabel>
        </div>
        <fieldset className="space-y-2 text-[13px]">
          <legend className="mb-1.5 text-[12.5px] font-medium">{t("What the student does")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {(d.exam === "speaking" ? ["1", "2", "3"] : ["1", "2"]).map((n) => (
              <label key={n} className="flex min-h-8 items-center gap-2"><input type="checkbox" checked={hasPart(d, n)} onChange={(e) => toggle(n, e.target.checked)} /> {t(d.exam === "speaking" ? "Part {n}" : "Task {n}", { n })}</label>
            ))}
          </div>
          {d.parts && <p className="text-[12px] text-muted-foreground">{t(d.exam === "speaking"
            ? "A part of Speaking is practice: it is marked by the criteria and gets no overall Speaking band."
            : "One task gets its own band: 20 minutes for Task 1, 40 for Task 2.")}</p>}
        </fieldset>
        {d.exam === "speaking" ? <>
          {hasPart(d, "1") && <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
            <FieldLabel label={t("Part 1: questions about the student")} hint={t("One question per line.")}><textarea value={d.part1} rows={7} onChange={(e) => set({ part1: e.target.value })} className={area} /></FieldLabel>
            {seconds("seconds1", d.seconds1, [30, 45, 60])}
          </div>}
          {hasPart(d, "2") && <><FieldLabel label={t("Part 2: the card")} hint={t("The task and its points. The student has 1 minute to prepare and up to 2 minutes to talk.")}><textarea value={d.part2} rows={6} maxLength={1500} onChange={(e) => set({ part2: e.target.value })} className={area} /></FieldLabel>
          <FieldLabel label={t("Follow-up after the card")} hint={t("Optional. One short question that fits any answer, as the examiner asks in the real test.")}><input value={d.followup2 ?? ""} maxLength={300} onChange={(e) => set({ followup2: e.target.value })} className={inputClass} /></FieldLabel></>}
          {hasPart(d, "3") && <><div className="grid gap-4 sm:grid-cols-[1fr_170px]">
            <FieldLabel label={t("Part 3: discussion questions")} hint={t("One question per line.")}><textarea value={d.part3} rows={5} onChange={(e) => set({ part3: e.target.value })} className={area} /></FieldLabel>
            {seconds("seconds3", d.seconds3, [60, 90, 120])}
          </div>
          <FieldLabel label={t("Part 3 follow-ups")} hint={t("Optional. The first line is asked after the first Part 3 question, the second after the second. Questions that fit any answer, for example \"Can you give me an example?\"")}><textarea value={d.followups3 ?? ""} rows={3} onChange={(e) => set({ followups3: e.target.value })} className={area} /></FieldLabel></>}
        </> : <>
          <FieldLabel label={t("Kind of test")}>
            <select value={d.kind} onChange={(e) => set({ kind: e.target.value })} className={inputClass}>
              <option value="academic">{t("Academic (Task 1 describes figures)")}</option>
              <option value="general">{t("General Training (Task 1 is a letter)")}</option>
            </select>
          </FieldLabel>
          {hasPart(d, "1") && <FieldLabel label={t("Task 1")}><textarea value={d.task1} rows={5} maxLength={2000} onChange={(e) => set({ task1: e.target.value })} className={area} /></FieldLabel>}
          {d.kind === "academic" && hasPart(d, "1") && (
            <fieldset className="space-y-3 rounded-[12px] border border-border/70 p-4">
              <legend className="px-1 text-[12.5px] font-medium">{t("Figures for Task 1 (optional)")}</legend>
              <p className="text-[12px] text-muted-foreground">{t("The student sees them as a table or a simple chart, and the AI checks the student's numbers against them.")}</p>
              <FigureFields value={{ chart: d.chart, title: d.figureTitle, unit: d.unit, table: d.table }}
                onChange={({ title, ...rest }) => set({ ...rest, ...(title !== undefined ? { figureTitle: title } : {}) })} />
              <p className="text-[12px] text-muted-foreground">{t("Or use a picture: a map, a plan, a process or a chart from a book.")}</p>
              <PictureField value={d.image} onChange={(image) => setD((x) => ({ ...x, image }) as ExamDraft)} />
            </fieldset>
          )}
          {hasPart(d, "2") && <FieldLabel label={t("Task 2")}><textarea value={d.task2} rows={5} maxLength={2000} onChange={(e) => set({ task2: e.target.value })} className={area} /></FieldLabel>}
        </>}
      </Card>

      <SaveBar draft={d} source={ai ? "ai" : "upload"} opened={opened} label={t("Save test")} ready={!problem} busy={drafting || uploads > 0} problem={problem && t(problem)} save={(to) => saveExamDraft(d, ai ? "ai" : "upload", to)} />
    </div></Materials>
  );
}
