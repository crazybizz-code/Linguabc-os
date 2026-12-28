import Link from "next/link";
import { recordingLinks } from "@/lib/speaking";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Avatar, Badge, Card, type Tone } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { content as parseContent, type AnswerKey, type Answers, type Marks } from "@/lib/questions";
import { ReviewDialog } from "./review";
import { aiConfigured } from "@/lib/ai/features";
import { asAsked, examOf } from "@/lib/exams";
import { COURSE_LABEL, type Course } from "@/lib/ai/draft";
import { assessmentBadge, buildViews, jobsFingerprint } from "@/lib/assessment/view";
import { LiveAssessments } from "@/components/assessment/live-status";

export const metadata = { title: "Homework" };
const TZ = "Asia/Tashkent";
const TONE: Record<string, Tone> = { not_started: "neutral", in_progress: "amber", submitted: "blue", reviewed: "green" };
const LABEL: Record<string, string> = { not_started: "Not started", in_progress: "In progress", submitted: "Submitted", reviewed: "Reviewed" };

export default async function HomeworkDetailPage({ params }: PageProps<"/homework/[id]">) {
  const { id } = await params;
  const { supabase, can, t, locale } = await requireAccess("/homework/[id]");
  const L = intlLocale(locale);
  const { data: h } = await supabase.from("homework")
    .select("id, due_at, assigned_at, note, group_id, assignment_id, groups(name), assignments(title, skill, level, course, library_item_id, content)").eq("id", id).maybeSingle();
  if (!h) notFound();
  const [{ data: subs }, { data: keyRow }] = await Promise.all([
    supabase.from("submissions").select("id, status, score, feedback, answers, submitted_at, reviewed_via, students(full_name)").eq("homework_id", id),
    supabase.from("homework").select("assignments(assignment_keys(answers))").eq("id", id).maybeSingle(),
  ]);
  const subIds = (subs ?? []).map((r) => r.id);
  // automatic assessment: what RLS lets this mentor see for these submissions
  const [{ data: jobs }, { data: versions }, { data: releases }, { data: asked }] = subIds.length ? await Promise.all([
    supabase.from("assessment_jobs").select("submission_id, status, hold_reason, last_error, requested_by, created_at").in("submission_id", subIds),
    supabase.from("submission_assessments").select("id, submission_id, version, source, band, final_score, flags, feedback, items, created_at, redacted_at, prompt_version, exam").in("submission_id", subIds),
    supabase.from("assessment_releases").select("id, submission_id, kind, assessment_id, supersedes, created_at").in("submission_id", subIds),
    supabase.from("submission_followups").select("submission_id, question_id, prompt").in("submission_id", subIds),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const views = buildViews(jobs ?? [], versions ?? [], releases ?? []);
  const body = parseContent(h.assignments?.content);
  const questions = body.questions ?? [];
  const exam = examOf(body.exam);
  // speaking: only when a Jamy admin has switched it on (0091); without that function it is off
  const spoken = questions.some((q) => q.type === "speak");
  const speakingOn = spoken && (await supabase.rpc("speaking_ai_on")).data === true;
  const aiOn = aiConfigured(exam === "speaking" ? "speaking_exam" : exam === "writing" ? "writing_exam" : "homework_marking") && (!spoken || speakingOn);
  // signed links for spoken answers, per submission (storage RLS: staff and the group's teacher)
  const recordings = new Map(await Promise.all((subs ?? []).filter((r) => r.status === "submitted" || r.status === "reviewed")
    .map(async (r) => [r.id, await recordingLinks(supabase, questions, (r.answers ?? {}) as Answers)] as const)));
  // PostgREST may embed the one-to-one key as an object or a one-element array.
  const keyEmbed = (keyRow?.assignments as { assignment_keys?: { answers: unknown } | { answers: unknown }[] | null } | null)?.assignment_keys;
  const keyed = ((Array.isArray(keyEmbed) ? keyEmbed[0]?.answers : keyEmbed?.answers) ?? {}) as AnswerKey;
  const rows = (subs ?? []).sort((a, b) => (a.students?.full_name ?? "").localeCompare(b.students?.full_name ?? ""));
  // Marking lives in the database, so the review dialog asks it rather than guessing.
  const graded = rows.filter((r) => r.status === "submitted" || r.status === "reviewed");
  const marksBySub = new Map(
    await Promise.all(graded.map(async (r) => [r.id, (await supabase.rpc("submission_marks", { p_submission: r.id })).data] as const)),
  );
  const done = rows.filter((r) => r.status === "submitted" || r.status === "reviewed").length;
  const scores = rows.map((r) => r.score).filter((s): s is number => s != null).map(Number);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const overdue = new Date(h.due_at).getTime() < Date.parse(new Date().toISOString());
  const fmt = (iso: string) => new Date(iso).toLocaleString(L, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const nq = questions.length;

  const checking = can("grade") && (jobs ?? []).some((j) => j.status === "pending" || j.status === "processing");

  return (
    <div className="space-y-5">
      {checking && <LiveAssessments homeworkId={id} fingerprint={jobsFingerprint(jobs ?? [])} />}
      <Link href="/homework" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Homework")}</Link>
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{h.assignments?.title}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {[h.groups?.name, h.assignments && t(COURSE_LABEL[h.assignments.course as Course]), h.assignments?.level, t("{n} questions", { n: nq }), t("due {date}", { date: fmt(h.due_at) })].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{t("Students")}</h2>
            <span className="text-[12.5px] text-muted-foreground">{t("{a}/{b} submitted", { a: done, b: rows.length })}</span>
          </div>
          {rows.length === 0 ? <p className="p-6 text-[13px] text-muted-foreground">{t("Nobody was in this group when the work was set.")}</p> : (
            <ul className="divide-y divide-border/50">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={r.students?.full_name ?? "?"} size="sm" />
                  <span className="flex-1 text-[13.5px] font-medium">{r.students?.full_name}</span>
                  {r.submitted_at && <span className="hidden text-[11.5px] text-muted-foreground sm:block">{fmt(r.submitted_at)}</span>}
                  {r.score != null && <span className="w-12 text-right text-[13px] font-semibold tabular-nums">{Math.round(Number(r.score))}%</span>}
                  {(() => { const b = assessmentBadge(r.status, views.get(r.id)); return b && <Badge tone={b.tone}>{t(b.label)}</Badge>; })()}
                  <Badge tone={r.status === "not_started" && overdue ? "red" : TONE[r.status]}>{t(r.status === "not_started" && overdue ? "Missed" : LABEL[r.status])}</Badge>
                  {(r.status === "submitted" || r.status === "reviewed") && can("grade") && (
                    <ReviewDialog ai={aiOn} submissionId={r.id} student={r.students?.full_name ?? ""} questions={asAsked(questions, (asked ?? []).filter((x) => x.submission_id === r.id))} groups={body.groups}
                      answers={(r.answers ?? {}) as Answers} keyed={keyed} marks={(marksBySub.get(r.id) ?? {}) as Marks}
                      score={r.score != null ? Number(r.score) : null} feedback={r.feedback} reviewed={r.status === "reviewed"} recordings={recordings.get(r.id)}
                      assessment={views.get(r.id)} material={!!body.passage?.trim() || questions.some((q) => q.data)} exam={exam} course={h.assignments?.course} byMentor={spoken && !speakingOn} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <dl className="divide-y divide-border/60 text-[13px]">
              {[[t("Set"), fmt(h.assigned_at)], [t("Due"), fmt(h.due_at)], [t("Submitted"), `${done}/${rows.length}`], [t("Average score"), avg != null ? `${avg}%` : "—"]].map(([k, v]) => (
                <div key={k} className="flex justify-between py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
            {!h.assignments?.library_item_id && (
              <Link href={`/homework/assignments/${h.assignment_id}`} className="mt-3 block text-[12.5px] font-medium text-[#12392B] underline">{t("Open the assignment")}</Link>
            )}
            {h.assignments?.library_item_id && (
              <Link href={`/homework/library/${h.assignments.library_item_id}`} className="mt-3 block text-[12.5px] font-medium text-[#12392B] underline">{t("Open the material")}</Link>
            )}
          </Card>
          {h.note && (
            <Card className="p-5">
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("Note for students")}</p>
              <p className="mt-2 whitespace-pre-line text-[13px]">{h.note}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
