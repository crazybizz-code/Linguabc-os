"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, Card, inputClass } from "@/components/ui/primitives";
import { TaskFigure } from "@/components/questions/figure";
import { useT } from "@/i18n/client";
import { LEVELS } from "@/lib/ai/draft";
import { blankExam, examFigure, examProblem, type ExamDraft, type ExamKind, type Figure } from "@/lib/exams";
import { EarlierDraft } from "../drafting";
import { useOnce } from "@/components/ai/use-once";
import { draftExam, saveExamDraft } from "../actions";

const area = `${inputClass} h-auto py-2 leading-relaxed`;

/** Writes a test by hand, or starts from an AI draft; either way the author edits and saves these fields. */
export function ExamForm({ exam, blocked }: { exam: ExamKind; blocked: string | null }) {
  const t = useT();
  const router = useRouter();
  const [d, setD] = useState<ExamDraft>(() => blankExam(exam));
  const [ai, setAi] = useState(false);   // the text came from the AI (kept as the assignment's source)
  const [topic, setTopic] = useState("");
  const once = useOnce();
  const [error, setError] = useState<string>();
  const [earlier, setEarlier] = useState(false);   // this draft was made before, and given again
  const [drafting, startDraft] = useTransition();
  const [saving, startSave] = useTransition();
  const write = (fresh: boolean) => startDraft(async () => {
    setError(undefined);
    const r: { draft?: ExamDraft; replayed?: boolean; error?: string } = await once((id) => draftExam({ exam, kind: d.exam === "writing" ? d.kind : "academic", level: d.level, topic }, id, fresh));
    if (r.error || !r.draft) setError(t(r.error ?? "Something went wrong. Try again."));
    else { setD(r.draft); setAi(true); setEarlier(Boolean(r.replayed)); }
  });
  const set = (patch: Record<string, string | number>) => setD((x) => ({ ...x, ...patch }) as ExamDraft);
  const problem = examProblem(d);
  const figure = d.exam === "writing" && !problem ? examFigure(d) : null;
  const seconds = (key: "seconds1" | "seconds3", value: number, options: number[]) => (
    <FieldLabel label={t("Time for each answer")}>
      <select value={value} onChange={(e) => set({ [key]: Number(e.target.value) })} className={inputClass}>
        {options.map((n) => <option key={n} value={n}>{t("{n} seconds", { n })}</option>)}
      </select>
    </FieldLabel>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <Card className="space-y-3 p-5">
        <h2 className="text-[15px] font-semibold">{t("Draft with AI")}</h2>
        {blocked ? <p className="text-[12.5px] text-muted-foreground">{t(blocked)} {t("You can write the test yourself below.")}</p> : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <FieldLabel label={t("Topic")} hint={t("Optional")}><input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} className={inputClass} /></FieldLabel>
            </div>
            <button type="button" disabled={drafting || saving} className={buttonPrimary} onClick={() => write(false)}>
              {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {t(drafting ? "Writing the test…" : "Write a draft")}
            </button>
          </div>
        )}
        {earlier && <EarlierDraft busy={drafting} onAnother={() => write(true)} />}
        <p className="text-[12px] text-muted-foreground">{t("The draft replaces what is below. Check it before you save: you are responsible for the questions.")}</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <FieldLabel label={t("Title")}><input value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Level")}><select value={d.level} onChange={(e) => set({ level: e.target.value })} className={inputClass}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></FieldLabel>
        </div>
        {d.exam === "speaking" ? <>
          <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
            <FieldLabel label={t("Part 1: questions about the student")} hint={t("One question per line.")}><textarea value={d.part1} rows={7} onChange={(e) => set({ part1: e.target.value })} className={area} /></FieldLabel>
            {seconds("seconds1", d.seconds1, [30, 45, 60])}
          </div>
          <FieldLabel label={t("Part 2: the card")} hint={t("The task and its points. The student has 1 minute to prepare and up to 2 minutes to talk.")}><textarea value={d.part2} rows={6} maxLength={1500} onChange={(e) => set({ part2: e.target.value })} className={area} /></FieldLabel>
          <FieldLabel label={t("Follow-up after the card")} hint={t("Optional. One short question that fits any answer, as the examiner asks in the real test.")}><input value={d.followup2 ?? ""} maxLength={300} onChange={(e) => set({ followup2: e.target.value })} className={inputClass} /></FieldLabel>
          <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
            <FieldLabel label={t("Part 3: discussion questions")} hint={t("One question per line.")}><textarea value={d.part3} rows={5} onChange={(e) => set({ part3: e.target.value })} className={area} /></FieldLabel>
            {seconds("seconds3", d.seconds3, [60, 90, 120])}
          </div>
          <FieldLabel label={t("Part 3 follow-ups")} hint={t("Optional. The first line is asked after the first Part 3 question, the second after the second. Questions that fit any answer, for example \"Can you give me an example?\"")}><textarea value={d.followups3 ?? ""} rows={3} onChange={(e) => set({ followups3: e.target.value })} className={area} /></FieldLabel>
        </> : <>
          <FieldLabel label={t("Kind of test")}>
            <select value={d.kind} onChange={(e) => set({ kind: e.target.value })} className={inputClass}>
              <option value="academic">{t("Academic (Task 1 describes figures)")}</option>
              <option value="general">{t("General Training (Task 1 is a letter)")}</option>
            </select>
          </FieldLabel>
          <FieldLabel label={t("Task 1")}><textarea value={d.task1} rows={5} maxLength={2000} onChange={(e) => set({ task1: e.target.value })} className={area} /></FieldLabel>
          {d.kind === "academic" && (
            <fieldset className="space-y-3 rounded-[12px] border border-border/70 p-4">
              <legend className="px-1 text-[12.5px] font-medium">{t("Figures for Task 1 (optional)")}</legend>
              <p className="text-[12px] text-muted-foreground">{t("The student sees them as a table or a simple chart, and the AI checks the student's numbers against them.")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <FieldLabel label={t("Show as")}>
                  <select value={d.chart} onChange={(e) => set({ chart: e.target.value as Figure["chart"] })} className={inputClass}>
                    <option value="table">{t("Table")}</option><option value="bar">{t("Bar chart")}</option><option value="line">{t("Line chart")}</option>
                  </select>
                </FieldLabel>
                <FieldLabel label={t("Title of the figures")}><input value={d.figureTitle} maxLength={200} onChange={(e) => set({ figureTitle: e.target.value })} className={inputClass} /></FieldLabel>
                <FieldLabel label={t("Unit")}><input value={d.unit} maxLength={60} onChange={(e) => set({ unit: e.target.value })} className={inputClass} /></FieldLabel>
              </div>
              <FieldLabel label={t("Table")} hint={t("One row per line, cells split by | or pasted from a spreadsheet. The first line is the column names.")}>
                <textarea value={d.table} rows={6} maxLength={6000} onChange={(e) => set({ table: e.target.value })} placeholder={"Year | Samarkand | Bukhara\n2015 | 210 | 180\n2025 | 540 | 390"} className={`${area} font-mono text-[12.5px]`} />
              </FieldLabel>
              {figure && <TaskFigure figure={figure} t={t} />}
            </fieldset>
          )}
          <FieldLabel label={t("Task 2")}><textarea value={d.task2} rows={5} maxLength={2000} onChange={(e) => set({ task2: e.target.value })} className={area} /></FieldLabel>
        </>}
      </Card>

      <div className="sticky bottom-3 z-[5] flex flex-wrap items-center justify-end gap-3 rounded-[16px] border border-border/70 bg-[#FCF8F4]/95 p-3 backdrop-blur">
        {error ? <span role="alert" className="mr-auto text-[12.5px] text-[#B4483D]">{error}</span>
          : problem && <span className="mr-auto text-[12.5px] text-[#9A5B1E]">{t(problem)}</span>}
        <button type="button" disabled={saving || drafting || !!problem} className={buttonPrimary} onClick={() => startSave(async () => {
          setError(undefined);
          const r = await saveExamDraft(d, ai ? "ai" : "upload");
          if (r.error) setError(t(r.error)); else router.push(`/homework/assignments/${r.id}`);
        })}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("Save test")}
        </button>
      </div>
    </div>
  );
}
