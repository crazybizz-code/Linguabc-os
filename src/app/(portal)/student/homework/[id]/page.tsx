import { readableScript } from "@/lib/ai/script";
import { recordingLinks } from "@/lib/speaking";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, ChevronLeft, Headphones, Layers, Mic, PenLine } from "lucide-react";
import { getPortalContext } from "@/lib/portal/context";
import { PortalCard } from "@/components/portal/cards";
import { Badge, buttonPrimary } from "@/components/ui/primitives";
import { asAsked, isWhole, testMinutes, testName, testOf } from "@/lib/exams";
import { homeworkMaterial } from "@/lib/library/homework";
import { MaterialView } from "@/components/library/material";
import { CueCards, type VocabWord } from "@/components/library/cue-cards";
import { QuestionList } from "@/components/questions/question-list";
import { content, type AnswerKey, type Answers, type Marks } from "@/lib/questions";
import { intlLocale } from "@/i18n";
import { AUDIO_BUCKET } from "@/lib/homework/files";
import { HomeworkFiles, SignedAudio } from "@/components/homework/signed";
import { EarlierAttempts } from "@/components/homework/attempts";
import { isReturned } from "@/lib/homework/status";
import { Quiz } from "./quiz";
import { HomeworkResult, type ResultView } from "@/components/assessment/homework-result";
import { LiveStatus } from "@/components/assessment/live-status";
import { statusFingerprint } from "@/components/assessment/fingerprint";

export const metadata = { title: "Homework" };

export default async function StudentHomeworkPage({ params }: PageProps<"/student/homework/[id]">) {
  const { id } = await params;
  const ctx = await getPortalContext("student");
  const { supabase, t } = ctx;
  const { data: h } = await supabase.from("homework").select("id, center_id, due_at, note, exam, exam_title, exam_parts, withdrawn_at, assignment_id, assignments(title, content, library_item_id, revision)").eq("id", id).maybeSingle();
  if (!h) notFound();
  const me = ctx.children[0];
  const [item, { data: sub }, { data: result }] = await Promise.all([
    h.assignments?.library_item_id ? homeworkMaterial(supabase, h.assignment_id, h.assignments.library_item_id) : null,
    me ? supabase.from("submissions").select("id, status, answers, attempt, return_note").eq("homework_id", id).eq("student_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("my_homework_result", { p_homework: id }),
  ]);
  const body = content(h.assignments?.content);
  // a speaking test: the questions as this student was asked them
  const { data: asked } = h.exam === "speaking" && sub?.id ? await supabase.from("submission_followups").select("question_id, prompt").eq("submission_id", sub.id) : { data: [] };
  const questions = asAsked(body.questions ?? [], asked ?? []);
  const { data: attempts } = sub && sub.attempt > 1 ? await supabase.from("submission_attempts").select("attempt, answers, marks, score, band, feedback, submitted_at, return_note, audio_purged_at").eq("submission_id", sub.id) : { data: [] };
  const heard = Object.fromEntries(await Promise.all((attempts ?? []).map(async (a) => [a.attempt, await recordingLinks(supabase, questions, (a.answers ?? {}) as Answers)] as const)));
  const L = intlLocale(ctx.locale);
  const res = result as (ResultView & { answers: Answers; key: AnswerKey | null; marks: Marks | null; transcript?: string; /** Not shown yet (0108). */ answers_hidden?: boolean; models?: Record<string, string> }) | null;
  const recordings = res ? await recordingLinks(supabase, questions, res.answers) : {};
  const vocab = (Array.isArray(item?.vocabulary) ? item.vocabulary : []) as VocabWord[];
  const exam = testOf(h.exam);
  const due = new Date(h.due_at);
  const late = due.getTime() < Date.parse(new Date().toISOString());

  return (
    <>
      <Link href="/student/homework" className="inline-flex items-center gap-1 px-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11"><ChevronLeft className="h-4 w-4" /> {t("Homework")}</Link>
      <PortalCard>
        <h1 className="text-[19px] font-semibold leading-snug tracking-[-0.02em]">{h.assignments?.title ?? h.exam_title}</h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          {t("Due {date}", { date: due.toLocaleString(intlLocale(ctx.locale), { timeZone: "Asia/Tashkent", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}
          {late && !res && !isReturned(sub) && <span className="ml-1.5 text-[#B4483D]">· {t("past due")}</span>}
        </p>
        {h.note && <p className="mt-3 rounded-[11px] bg-[#F5ECE8]/80 px-3 py-2.5 text-[13px]"><span className="font-medium">{t("From your mentor:")}</span> {h.note}</p>}
        {h.withdrawn_at && <p className="mt-3 text-[13px] text-muted-foreground">{t("Your teacher withdrew this homework. Your work and its result stay here.")}</p>}
      </PortalCard>

      {isReturned(sub) && (
        <PortalCard title={t("Correct your homework")} action={<Badge tone="amber">{t("Returned")}</Badge>}>
          <p className="whitespace-pre-line text-[13.5px]"><span className="font-medium">{t("From your mentor:")}</span> {sub?.return_note}</p>
          <p className="mt-2 text-[12.5px] text-muted-foreground">{t("Change your answers below and submit again.")}</p>
        </PortalCard>
      )}

      {res && (
        <PortalCard title={t("Your result")} action={res.status === "reviewed" ? <Badge tone="green">{t("Reviewed")}</Badge> : <Badge tone="blue">{t("Submitted")}</Badge>}>
          <HomeworkResult res={res} questions={questions} t={t} />
          {res.status === "submitted" && (
            <LiveStatus homeworkId={h.id} fingerprint={statusFingerprint(res)} label={t("This page updates by itself when your result is ready.")} />
          )}
        </PortalCard>
      )}

      {item && <PortalCard><MaterialView item={item} t={t} /></PortalCard>}
      {body.library_audio && <PortalCard><SignedAudio bucket="library-audio" path={body.library_audio} /></PortalCard>}
      {!item && body.audio_path && <PortalCard><SignedAudio bucket={AUDIO_BUCKET} path={body.audio_path} /></PortalCard>}
      {!item && !body.audio_path && body.audio_url && <PortalCard><audio controls preload="metadata" src={body.audio_url} className="w-full" /></PortalCard>}
      {!item && body.passage && <PortalCard><div className="library-prose whitespace-pre-line">{body.passage}</div></PortalCard>}
      {res && body.sections?.map((s) => (
        <PortalCard key={s.id} title={s.title}>
          <details>
            <summary className="cursor-pointer text-[13px] font-medium">{t(s.passage ? "Read the text again" : "Listen again")}</summary>
            {s.audio_path && <div className="mt-3"><SignedAudio bucket="library-audio" path={s.audio_path} /></div>}
            {s.passage && <div className="library-prose mt-3 whitespace-pre-line">{s.passage}</div>}
          </details>
        </PortalCard>
      ))}
      {!!body.files?.length && (!exam || res) && <PortalCard title={t("Files")}><HomeworkFiles files={body.files} /></PortalCard>}
      {!item && res?.transcript && <PortalCard title={t("Script")}><div className="library-prose whitespace-pre-line">{readableScript(res.transcript)}</div></PortalCard>}

      {res ? (
        <>
          {vocab.length > 0 && (
            <PortalCard icon={Layers} title={t("Words from this text")}>
              <CueCards deckId={String(h.assignments?.library_item_id)} words={vocab} />
            </PortalCard>
          )}
          <PortalCard title={t(res.answers_hidden ? "Your answers" : "Answers")}>
            {res.answers_hidden && <p className="mb-4 rounded-[11px] bg-[#F5ECE8]/80 px-3 py-2.5 text-[13px]">{t("Your teacher will show the right answers when everyone has finished.")}</p>}
            <QuestionList questions={questions} groups={body.groups} answers={res.answers}
              answerKey={res.key ?? {}} marks={res.marks ?? undefined} t={t} showMine recordings={recordings} hidden={res.answers_hidden} />
          </PortalCard>
          {res.models && questions.some((q) => res.models![q.id]) && (
            <PortalCard title={t("Model answers")}>
              <p className="text-[12.5px] text-muted-foreground">{t("One good way to answer. Yours can be different and just as good.")}</p>
              {questions.filter((q) => res.models![q.id]).map((q) => (
                <details key={q.id} className="mt-3 rounded-[11px] border border-border/60 px-3 py-2 text-[13px]">
                  <summary className="cursor-pointer whitespace-pre-line font-medium">{q.prompt.slice(0, 120)}</summary>
                  <p className="mt-2 whitespace-pre-line">{res.models![q.id]}</p>
                </details>
              ))}
            </PortalCard>
          )}
        </>
      ) : exam ? (
        <PortalCard icon={exam === "speaking" ? Mic : exam === "writing" ? PenLine : exam === "listening" ? Headphones : BookOpen} title={testName(exam, h.exam_parts, t)}>
          <p className="text-[13.5px]">{t(exam === "speaking"
            ? isWhole(exam, h.exam_parts) ? "Parts 1 to 3, about 15 minutes. You need a microphone and a quiet room. Each answer is recorded once." : "Speaking practice. You need a microphone and a quiet room. Each answer is recorded once."
            : exam === "listening" ? "40 questions, {n} minutes. You hear each part once, and the clock does not stop once you start. Use headphones."
            : exam === "reading" ? "40 questions, {n} minutes. The clock does not stop once you start."
            : isWhole(exam, h.exam_parts) ? "Task 1 and Task 2, 60 minutes together. The clock does not stop once you start." : "One task, {n} minutes. The clock does not stop once you start.", { n: testMinutes(exam, h.exam_parts) })}</p>
          <a href={`/exam/homework/${h.id}`} className={`${buttonPrimary} mt-4`}>{t(sub?.status === "in_progress" ? "Continue the test" : "Open the test")}</a>
        </PortalCard>
      ) : (
        me ? <Quiz homeworkId={h.id} centerId={h.center_id} studentId={me.id} questions={questions} groups={body.groups} initial={(sub?.answers ?? {}) as Answers} revision={h.assignments?.revision} /> : null
      )}
      {!!attempts?.length && (
        <PortalCard title={t("Earlier attempts")}>
          <EarlierAttempts attempts={attempts} recordings={heard} questions={questions} groups={body.groups} t={t}
            when={(iso) => new Date(iso).toLocaleString(L, { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} />
        </PortalCard>
      )}
    </>
  );
}
