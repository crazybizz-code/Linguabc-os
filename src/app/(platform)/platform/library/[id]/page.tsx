import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Pencil } from "lucide-react";
import { getPlatformContext } from "@/lib/auth/platform";
import { Badge, buttonSecondary, Card, type Tone } from "@/components/ui/primitives";
import { SetView, TeacherNotes, type SetKey } from "@/components/library/set-view";
import { MaterialView } from "@/components/library/material";
import { QuestionList } from "@/components/questions/question-list";
import { readableScript } from "@/lib/ai/script";
import { audioUrl, LIBRARY_AUDIO } from "@/lib/audio";
import { EVENT_LABEL, materialLabels, STATUS_LABEL } from "@/lib/library/labels";
import type { AnswerKey, Question, QuestionGroup } from "@/lib/questions";
import { intlLocale } from "@/i18n";
import { ReviewControls } from "./controls";

export const metadata = { title: "Review" };
const TONE: Record<string, Tone> = { draft: "amber", published: "green", hidden: "neutral" };
type Section = { id: string; title: string; passage?: string; audio_path?: string; groups?: QuestionGroup[]; questions: Question[] };
type Word = { word: string; pos?: string; definition?: string; example?: string; phonetic?: string; translation?: string };
type State = { fingerprint: string; problem: string | null; edited: boolean; reviewed: boolean };

/** One imported item as it is stored, with its key, for the reviewer. */
export default async function LibraryReviewPage({ params }: PageProps<"/platform/library/[id]">) {
  const { id } = await params;
  const { supabase, locale, t } = await getPlatformContext();
  if (!/^[a-z0-9-]{5,40}$/.test(id)) notFound();
  // the state first: a change after it makes the review refuse, never pass unseen
  const { data: raw } = await supabase.rpc("library_review_state", { p_external_id: id });
  const state = raw as unknown as State | null;
  const { data: imp } = await supabase.from("library_imports").select("*").eq("external_id", id).maybeSingle();
  if (!imp || !state) notFound();
  const [{ data: item }, { data: itemKey }, { data: test }, { data: testKey }, { data: set }, { data: setKeyRow }, { data: events }] = await Promise.all([
    supabase.from("library_items").select("*").eq("id", imp.item_id ?? "").maybeSingle(),
    supabase.from("library_answer_keys").select("answers").eq("item_id", imp.item_id ?? "").maybeSingle(),
    imp.test_id ? supabase.from("library_tests").select("*").eq("id", imp.test_id).maybeSingle() : { data: null },
    imp.test_id ? supabase.from("library_test_keys").select("answers, transcripts").eq("test_id", imp.test_id).maybeSingle() : { data: null },
    imp.set_id ? supabase.from("library_sets").select("*").eq("id", imp.set_id).maybeSingle() : { data: null },
    imp.set_id ? supabase.from("library_set_keys").select("answers, transcript, staff_notes").eq("set_id", imp.set_id).maybeSingle() : { data: null },
    supabase.from("library_events").select("id, at, action, note").eq("ref", imp.item_id ?? imp.test_id ?? imp.set_id ?? "").order("at", { ascending: false }).limit(20),
  ]);
  const about = item ?? test ?? set, setKey = setKeyRow as SetKey | null;
  if (!about) notFound();
  const sections = (test?.sections ?? []) as unknown as Section[];
  const scripts = (testKey?.transcripts ?? {}) as Record<string, string>;
  const audio = await Promise.all(sections.map((s) => audioUrl(supabase, s.audio_path, LIBRARY_AUDIO)));
  const first = sections.map((_, i) => 1 + sections.slice(0, i).reduce((n, s) => n + s.questions.length, 0));
  const editor = item?.kind === "podcast" ? `/platform/podcasts/${item.id}` : test ? `/platform/tests/${test.id}` : null;
  const level = item?.level_min ?? test?.level ?? set?.level;
  const vocabulary = (item?.vocabulary ?? []) as unknown as Word[], discussion = (item?.discussion ?? []) as unknown as string[];
  const when = (d: string) => new Date(d).toLocaleString(intlLocale(locale), { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-5">
      <Link href="/platform/library" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Library import")}</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            <Badge tone={TONE[about.status]}>{t(STATUS_LABEL[about.status])}</Badge>
            {about.status !== "published" && <Badge tone={state.reviewed ? "blue" : "amber"}>{t(state.reviewed ? "Reviewed" : "To review")}</Badge>}
            {[...materialLabels(imp.material, (test ?? set)?.course).map((l) => t(l)), level, imp.external_id, t("revision {n}", { n: imp.revision })].filter(Boolean).join(" · ")}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.03em]">{about.title}</h1>
          {(item ?? set)?.description && <p className="mt-2 text-[13.5px] text-muted-foreground">{(item ?? set)!.description}</p>}
          {set && <p className="mt-1 text-[12px] text-muted-foreground">{set.topics.join(" · ")}</p>}
          {state.edited && <p className="mt-2 text-[12.5px] text-[#9A5B1E]">{t("Edited in Jamy after the import.")}</p>}
        </div>
        {editor && <Link href={editor} className={buttonSecondary}><Pencil className="h-4 w-4" /> {t("Edit or record")}</Link>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          {item && <Card className="p-6"><MaterialView item={item} t={t} /></Card>}
          {item && (
            <Card className="p-6">
              <h2 className="mb-3 text-[16px] font-semibold">{t("Questions")}</h2>
              <QuestionList questions={(item.questions ?? []) as unknown as Question[]} answerKey={(itemKey?.answers ?? {}) as AnswerKey} t={t} />
            </Card>
          )}
          {set && <SetView content={set.content} answers={setKey?.answers ?? {}} transcript={setKey?.transcript} t={t} />}
          {set && <TeacherNotes notes={setKey?.staff_notes} content={set.content} t={t} />}
          {sections.map((s, i) => (
            <Card key={s.id} className="space-y-5 p-6">
              <h2 className="text-[16px] font-semibold">{i + 1}. {s.title}</h2>
              {audio[i] && <audio controls preload="none" src={audio[i]!} className="w-full" />}
              <div className="library-prose max-h-[420px] overflow-y-auto whitespace-pre-line rounded-[12px] border border-border/60 p-4">{s.passage ?? readableScript(scripts[s.id] ?? "")}</div>
              <QuestionList questions={s.questions} groups={s.groups} start={first[i]} answerKey={(testKey?.answers ?? {}) as AnswerKey} t={t} />
            </Card>
          ))}
        </div>
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="mb-3 text-[15px] font-semibold">{t("Review and publish")}</h2>
            <ReviewControls id={imp.external_id} status={about.status} reviewed={state.reviewed} fingerprint={state.fingerprint} problem={state.problem} deletable={item?.kind === "article" || !!set} reading={test?.skill === "reading" ? (test.course === "ielts_general" ? "general" : "academic") : undefined} />
          </Card>
          {vocabulary.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-2 text-[15px] font-semibold">{t("Key vocabulary")}</h2>
              <ul className="divide-y divide-border/60">
                {vocabulary.map((v) => <li key={v.word} className="py-2 text-[12.5px]"><span className="font-medium">{v.word}</span> <span className="text-muted-foreground">{[v.phonetic, v.pos, v.translation].filter(Boolean).join(" · ")}</span><br />{v.definition} <em className="text-muted-foreground">{v.example}</em></li>)}
              </ul>
            </Card>
          )}
          {discussion.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-2 text-[15px] font-semibold">{t("Discussion questions")}</h2>
              <ul className="list-disc space-y-1 pl-5 text-[12.5px]">{discussion.map((d) => <li key={d}>{d}</li>)}</ul>
            </Card>
          )}
          <Card className="p-5">
            <h2 className="mb-2 text-[15px] font-semibold">{t("History")}</h2>
            <ul className="space-y-1.5 text-[12.5px]">
              {(events ?? []).map((e) => <li key={e.id}><span className="font-medium">{t(EVENT_LABEL[e.action] ?? e.action)}</span> <span className="text-muted-foreground">{when(e.at)}{e.note ? ` · ${e.note}` : ""}</span></li>)}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
