import type { ReactNode } from "react";
import { Card } from "@/components/ui/primitives";
import { QuestionList } from "@/components/questions/question-list";
import { audioUrl, LIBRARY_AUDIO } from "@/lib/audio";
import type { Question, QuestionGroup } from "@/lib/questions";
import type { T } from "@/i18n";

type Section = { id: string; title?: string; passage?: string; audio_path?: string; groups?: QuestionGroup[]; questions?: Question[] };
export const testSections = (raw: unknown) => (Array.isArray(raw) ? raw : []) as Section[];

/** The parts of a Library test as staff see them: never the key. `action`: what can be done with a part. */
export async function TestPreview({ supabase, sections, t, action }: { supabase: Parameters<typeof audioUrl>[0]; sections: Section[]; t: T; action?: (s: Section) => ReactNode }) {
  const urls = await Promise.all(sections.map((s) => audioUrl(supabase, s.audio_path, LIBRARY_AUDIO)));
  const starts = sections.map((_, i) => 1 + sections.slice(0, i).reduce((a, x) => a + (x.questions?.length ?? 0), 0));
  return sections.map((s, i) => {
    const qs = s.questions ?? [], from = starts[i];
    return (
      <Card key={s.id} className="space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold">
            {s.title} <span className="ml-1 text-[12.5px] font-normal text-muted-foreground">{t("Questions {a}–{b}", { a: String(from), b: String(from + qs.length - 1) })}</span>
          </h2>
          {action?.(s)}
        </div>
        {urls[i] && <audio controls preload="none" src={urls[i]!} className="w-full" />}
        {s.passage && <div className="library-prose max-h-[480px] overflow-y-auto whitespace-pre-line rounded-[12px] bg-white/60 p-4">{s.passage}</div>}
        <QuestionList questions={qs} groups={s.groups} answerKey={{}} t={t} start={from} />
      </Card>
    );
  });
}
