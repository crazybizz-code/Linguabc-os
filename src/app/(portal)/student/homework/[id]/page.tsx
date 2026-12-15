import { readableScript } from "@/lib/ai/script";
import { recordingLinks } from "@/lib/speaking";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Layers } from "lucide-react";
import { getPortalContext } from "@/lib/portal/context";
import { PortalCard } from "@/components/portal/cards";
import { Badge } from "@/components/ui/primitives";
import { MaterialView } from "@/components/library/material";
import { CueCards, type VocabWord } from "@/components/library/cue-cards";
import { QuestionList } from "@/components/questions/question-list";
import { content, type AnswerKey, type Answers, type Marks } from "@/lib/questions";
import { intlLocale } from "@/i18n";
import { audioUrl } from "@/lib/audio";
import { Quiz } from "./quiz";
import type { AssessmentItem } from "@/lib/assessment/view";

export const metadata = { title: "Homework" };

export default async function StudentHomeworkPage({ params }: PageProps<"/student/homework/[id]">) {
  const { id } = await params;
  const ctx = await getPortalContext("student");
  const { supabase, t } = ctx;
  const { data: h } = await supabase.from("homework").select("id, center_id, due_at, note, assignments(title, content, library_item_id)").eq("id", id).maybeSingle();
  if (!h) notFound();
  const me = ctx.children[0];
  const [{ data: item }, { data: sub }, { data: result }] = await Promise.all([
    h.assignments?.library_item_id
      ? supabase.from("library_items").select("kind, title, body_html, body_format, audio_url, transcript, author, source_name, licence, source_url, vocabulary").eq("id", h.assignments.library_item_id).maybeSingle()
      : Promise.resolve({ data: null }),
    me ? supabase.from("submissions").select("status, answers").eq("homework_id", id).eq("student_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("my_homework_result", { p_homework: id }),
  ]);
  const body = content(h.assignments?.content);
  const questions = body.questions ?? [];
  const res = result as {
    status: string; score: number | null; feedback: string | null; answers: Answers; key: AnswerKey | null; marks: Marks; transcript?: string;
    assessment_state?: "checking" | "teacher"; assessment?: { band?: number; by_teacher?: boolean; items?: Record<string, AssessmentItem> };
  } | null;
  const audio = body.audio_url ?? (await audioUrl(supabase, body.audio_path));
  const recordings = res ? await recordingLinks(supabase, questions, res.answers) : {};
  const vocab = (Array.isArray(item?.vocabulary) ? item.vocabulary : []) as VocabWord[];
  const due = new Date(h.due_at);
  const late = due.getTime() < Date.parse(new Date().toISOString());

  return (
    <>
      <Link href="/student/homework" className="inline-flex items-center gap-1 px-1 text-[12.5px] text-muted-foreground"><ChevronLeft className="h-4 w-4" /> {t("Homework")}</Link>
      <PortalCard>
        <h1 className="text-[19px] font-semibold leading-snug tracking-[-0.02em]">{h.assignments?.title}</h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          {t("Due {date}", { date: due.toLocaleString(intlLocale(ctx.locale), { timeZone: "Asia/Tashkent", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}
          {late && !res && <span className="ml-1.5 text-[#B4483D]">· {t("past due")}</span>}
        </p>
        {h.note && <p className="mt-3 rounded-[11px] bg-[#F5ECE8]/80 px-3 py-2.5 text-[13px]"><span className="font-medium">{t("From your mentor:")}</span> {h.note}</p>}
      </PortalCard>

      {res && (
        <PortalCard title={t("Your result")} action={res.status === "reviewed" ? <Badge tone="green">{t("Reviewed")}</Badge> : <Badge tone="blue">{t("Submitted")}</Badge>}>
          {res.score != null
            ? <p className="text-[30px] font-semibold tracking-[-0.03em]">{Math.round(Number(res.score))}%</p>
            : res.status === "submitted"
              ? res.assessment_state === "checking"
                ? <p className="text-[15px] font-medium text-[#3E6378]">{t("Being checked")}<span className="mt-1 block text-[12.5px] font-normal text-muted-foreground">{t("Your written or spoken answers are being checked. Your result will appear here, usually within a few minutes; your teacher may look at it first.")}</span></p>
                : <p className="text-[15px] font-medium text-[#9A5B1E]">{t("Waiting for review")}<span className="mt-1 block text-[12.5px] font-normal text-muted-foreground">{t("Your teacher will mark the written or spoken part and set the score.")}</span></p>
              : <p className="text-[30px] font-semibold tracking-[-0.03em]">—</p>}
          {res.assessment?.band != null && <p className="mt-1 text-[13px] font-medium">{t("Estimated IELTS band {band}", { band: res.assessment.band.toFixed(1) })}</p>}
          {res.feedback && <p className="mt-2 rounded-[11px] bg-[#F5ECE8]/80 px-3 py-2.5 text-[13px]"><span className="font-medium">{t(res.assessment && !res.assessment.by_teacher ? "Feedback:" : "Mentor feedback:")}</span> {res.feedback}</p>}
          {res.assessment && !res.assessment.by_teacher && <p className="mt-2 text-[11.5px] text-muted-foreground">{t("Checked automatically. Your teacher can change this result.")}</p>}
          {Object.entries(res.assessment?.items ?? {}).map(([qid, it]) => (
            <details key={qid} className="mt-3 rounded-[11px] border border-border/60 px-3 py-2 text-[13px]">
              <summary className="cursor-pointer font-medium">{(questions.find((q) => q.id === qid)?.prompt ?? "").slice(0, 70)} · {t("band {band}", { band: it.band?.toFixed(1) ?? "—" })}</summary>
              <ul className="mt-1.5 space-y-0.5">
                {(it.criteria ?? []).map((c) => <li key={c.name}><span className="font-medium">{t(c.name)} {c.band.toFixed(1)}</span>{c.comment ? ` · ${c.comment}` : ""}</li>)}
              </ul>
              {(it.corrections ?? []).length > 0 && <>
                <p className="mt-2 font-medium">{t("Try this")}</p>
                <ul className="space-y-0.5">{it.corrections!.map((c, i) => <li key={i}><s className="text-[#B4483D]">{c.original}</s> → <span className="text-[#3F6B4A]">{c.better}</span>{c.why ? <span className="text-muted-foreground"> · {c.why}</span> : null}</li>)}</ul>
              </>}
              {it.feedback && <p className="mt-2 text-muted-foreground">{it.feedback}</p>}
            </details>
          ))}
        </PortalCard>
      )}

      {item && <PortalCard><MaterialView item={item} t={t} /></PortalCard>}
      {!item && audio && <PortalCard><audio controls preload="none" src={audio} className="w-full" /></PortalCard>}
      {!item && body.audio_path && !audio && <PortalCard><p className="text-[13px] text-[#B4483D]">{t("The recording could not be loaded. Refresh the page or tell your mentor.")}</p></PortalCard>}
      {!item && body.passage && <PortalCard><div className="library-prose whitespace-pre-line">{body.passage}</div></PortalCard>}
      {!item && res?.transcript && <PortalCard title={t("Script")}><div className="library-prose whitespace-pre-line">{readableScript(res.transcript)}</div></PortalCard>}

      {res ? (
        <>
          {vocab.length > 0 && (
            <PortalCard icon={Layers} title={t("Words from this text")}>
              <CueCards deckId={String(h.assignments?.library_item_id)} words={vocab} />
            </PortalCard>
          )}
          <PortalCard title={t("Answers")}>
            <QuestionList questions={questions} groups={body.groups} answers={res.answers}
              answerKey={res.key ?? {}} marks={res.marks} t={t} showMine recordings={recordings} />
          </PortalCard>
        </>
      ) : (
        me ? <Quiz homeworkId={h.id} centerId={h.center_id} studentId={me.id} questions={questions} groups={body.groups} initial={(sub?.answers ?? {}) as Answers} /> : null
      )}
    </>
  );
}
