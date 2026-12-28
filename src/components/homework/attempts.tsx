import { QuestionList } from "@/components/questions/question-list";
import type { T } from "@/i18n";
import type { Answers, Marks, Question, QuestionGroup } from "@/lib/questions";

export type Attempt = {
  attempt: number; answers: unknown; marks: unknown; score: number | null; band: number | null; feedback: string | null;
  submitted_at: string | null; return_note: string; audio_purged_at: string | null;
};

/** Work that was returned for correction, as it was handed in and marked then. Newest first. */
export function EarlierAttempts({ attempts, questions, groups, recordings, t, when }: {
  attempts: Attempt[]; questions: Question[]; groups?: QuestionGroup[]; recordings: Record<number, Record<string, string>>; t: T; when: (iso: string) => string;
}) {
  return (
    <div className="space-y-2">
      {[...attempts].sort((a, b) => b.attempt - a.attempt).map((a) => (
        <details key={a.attempt} className="rounded-[12px] border border-border/70 bg-white/40 px-3 py-2 text-[12.5px]">
          <summary className="cursor-pointer font-medium">
            {[t("Attempt {n}", { n: a.attempt }), a.submitted_at && when(a.submitted_at), a.score != null && `${Math.round(Number(a.score))}%`, a.band != null && t("band {band}", { band: Number(a.band).toFixed(1) })].filter(Boolean).join(" · ")}
          </summary>
          <p className="mt-2 whitespace-pre-line"><span className="font-medium">{t("To correct:")}</span> {a.return_note}</p>
          {a.feedback && <p className="mt-1 whitespace-pre-line"><span className="font-medium">{t("Feedback:")}</span> {a.feedback}</p>}
          {a.audio_purged_at && <p className="mt-1 text-muted-foreground">{t("The recordings were deleted after the retention period.")}</p>}
          <div className="mt-3">
            <QuestionList questions={questions} groups={groups} answers={(a.answers ?? {}) as Answers} answerKey={{}} marks={(a.marks ?? {}) as Marks} t={t} showMine recordings={recordings[a.attempt]} />
          </div>
        </details>
      ))}
    </div>
  );
}
