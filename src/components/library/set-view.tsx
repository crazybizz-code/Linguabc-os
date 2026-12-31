import { Card } from "@/components/ui/primitives";
import { HomeworkFiles, SignedAudio } from "@/components/homework/signed";
import { QuestionList } from "@/components/questions/question-list";
import { readableScript } from "@/lib/ai/script";
import { LIBRARY_AUDIO } from "@/lib/audio";
import { examParts, testMinutes, testOf } from "@/lib/exams";
import { content as parse, type AnswerKey } from "@/lib/questions";
import type { T } from "@/i18n";

export type StaffNotes = { teacher?: string; models?: Record<string, string> };
export type SetKey = { answers?: AnswerKey; transcript?: string | null; staff_notes?: StaffNotes };

/** Notes for teachers and model answers: staff only, students see model answers when a teacher shows them (0108). */
export function TeacherNotes({ notes, content, t }: { notes?: StaffNotes; content: unknown; t: T }) {
  const models = (parse(content).questions ?? []).flatMap((q, i) => (notes?.models?.[q.id] ? [{ id: q.id, n: i + 1, text: notes.models[q.id] }] : []));
  if (!notes?.teacher && !models.length) return null;
  return (
    <Card className="space-y-4 p-5">
      {notes?.teacher && <div><h2 className="mb-1.5 text-[15px] font-semibold">{t("Notes for teachers")}</h2><p className="whitespace-pre-line text-[13px]">{notes.teacher}</p></div>}
      {models.length > 0 && (
        <div>
          <h2 className="text-[15px] font-semibold">{t("Model answers")}</h2>
          <p className="mb-2 text-[12px] text-muted-foreground">{t("Only teachers see these. You can show them to the students after the homework closes.")}</p>
          {models.map((m) => <details key={m.id} className="border-t border-border/60 py-2 text-[13px]"><summary className="cursor-pointer font-medium">{t("Question {n}", { n: m.n })}</summary><p className="mt-2 whitespace-pre-line">{m.text}</p></details>)}
        </div>
      )}
    </Card>
  );
}

/** A Library set as staff see it: what the students get, and the key where the reader may have it. */
export function SetView({ content, answers, transcript, t, hint }: { content: unknown; answers: AnswerKey; transcript?: string | null; t: T; hint?: string }) {
  const c = parse(content), qs = c.questions ?? [], exam = testOf(c.exam);
  return (
    <>
      {(c.passage || transcript || c.library_audio || c.files?.length || exam) && (
        <Card className="space-y-4 p-6">
          {exam && <p className="text-[13px] text-muted-foreground">{t(exam === "speaking" ? "The students take it in the test screen: each question is read aloud and the answers are recorded." : "The students take it in the test screen, {n} minutes on the clock.", { n: testMinutes(exam, examParts(qs)) })}</p>}
          {c.library_audio && <SignedAudio bucket={LIBRARY_AUDIO} path={c.library_audio} />}
          {c.files && <HomeworkFiles files={c.files} />}
          {c.passage && <div className="library-prose whitespace-pre-line">{c.passage}</div>}
          {transcript && (
            <details>
              <summary className="cursor-pointer text-[12px] text-muted-foreground">{t("Script — students see it only together with the right answers.")}</summary>
              <div className="library-prose mt-2 whitespace-pre-line">{readableScript(transcript)}</div>
            </details>
          )}
        </Card>
      )}
      <Card className="p-6">
        <h2 className="text-[16px] font-semibold">{t("Questions")}</h2>
        {hint && <p className="text-[12px] text-muted-foreground">{t(hint)}</p>}
        <div className="mt-3"><QuestionList questions={qs} groups={c.groups} answerKey={answers} t={t} /></div>
      </Card>
    </>
  );
}
