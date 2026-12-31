import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card } from "@/components/ui/primitives";
import { levelRange } from "@/lib/library/render";
import { QuestionList } from "@/components/questions/question-list";
import type { AnswerKey, Question } from "@/lib/questions";
import type { Json } from "@/lib/supabase/database.types";
import { MaterialView } from "@/components/library/material";
import { todayISO } from "@/lib/dates";
import { AssignDialog } from "./assign";
import { groupsToAssign } from "@/lib/homework/groups";

export const metadata = { title: "Library item" };

export default async function LibraryItemPage({ params }: PageProps<"/homework/library/[id]">) {
  const { id } = await params;
  const { supabase, workspace, can, t } = await requireAccess("/homework/library/[id]");
  const [{ data: published }, { data: libraryKey }, groups] = await Promise.all([
    supabase.from("library_items").select("*").eq("id", id).eq("status", "published").maybeSingle(),
    // null when Jamy has not opened the Library for this centre (0098)
    supabase.rpc("library_item_key", { p_center: workspace.centerId, p_item: id }),
    can("author") ? groupsToAssign(supabase, workspace.centerId) : [],
  ]);
  // hidden or unpublished since: what this centre's homework kept of it
  // or its key, when the centre has set it before
  const kept = published && libraryKey ? null : (await supabase.from("assignment_materials").select("*, assignments(level, content, assignment_keys(answers))")
    .eq("center_id", workspace.centerId).eq("library_item_id", id).limit(1).maybeSingle()).data;
  const a = kept?.assignments;
  const item = published ?? (kept && a ? { ...kept, id, summary: null, level_min: a.level, level_max: a.level, questions: (a.content as { questions?: Json })?.questions ?? [] } : null);
  if (!item) notFound();
  // a one-to-one embed may come as an object or a list of one
  const ownKey = [a?.assignment_keys ?? []].flat()[0]?.answers;
  // the centre's copy may be older than the item: only its own key fits its own questions
  const same = !published || JSON.stringify((a?.content as { questions?: Json } | undefined)?.questions) === JSON.stringify(published.questions);
  const key = libraryKey ?? (same ? ownKey : undefined);
  const questions = (item.questions ?? []) as Question[];
  const answers = (key ?? {}) as AnswerKey;
  const due = new Date(`${todayISO()}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 3);

  return (
    <div className="space-y-5">
      <Link href="/homework/library" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Library")}</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            <Badge tone="neutral" dot={false}>{levelRange(item.level_min, item.level_max)}</Badge>
            {t(item.kind === "podcast" ? "Podcast" : "Article")} · {item.source_name}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.03em]">{item.title}</h1>
          {!published && <p className="mt-2 text-[13px] text-[#9A5B1E]">{t("No longer in the library. Homework that was set with it keeps this copy.")}</p>}
          {item.summary && <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{item.summary}</p>}
        </div>
        {published && can("author") && <AssignDialog itemId={item.id} groups={groups} defaultDue={due.toISOString().slice(0, 10)} />}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Card className="p-6">
          <MaterialView item={item} t={t} />
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold">{t("Questions")}</h2>
            <p className="mb-3 text-[12px] text-muted-foreground">{t(key ? "Correct answers are shown to staff only." : "You see the correct answers once you set this for a group. Answers are still marked automatically.")}</p>
            <QuestionList questions={questions} answerKey={answers} t={t} />
          </Card>
          {Array.isArray(item.vocabulary) && item.vocabulary.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-2 text-[15px] font-semibold">{t("Key vocabulary")}</h2>
              <ul className="divide-y divide-border/60">
                {(item.vocabulary as { word: string; definition?: string }[]).slice(0, 10).map((v) => (
                  <li key={v.word} className="py-2 text-[12.5px]"><span className="font-medium">{v.word}</span>{v.definition && <span className="text-muted-foreground"> — {v.definition}</span>}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
