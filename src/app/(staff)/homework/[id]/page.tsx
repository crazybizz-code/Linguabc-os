import Link from "next/link";
import { recordingLinks } from "@/lib/speaking";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Avatar, Badge, Card, type Tone } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { content as parseContent, type AnswerKey, type Answers, type Marks } from "@/lib/questions";
import { ReviewDialog } from "./review";
import { ChangeDialog, ReturnDialog, ShowAnswersDialog, WithdrawDialog, type AnswerState } from "./manage";
import { EarlierAttempts } from "@/components/homework/attempts";
import { handedIn, isIn, isReturned } from "@/lib/homework/status";
import { aiConfigured } from "@/lib/ai/features";
import { asAsked, isObjective, testName, testOf } from "@/lib/exams";
import { TestResult, type TestResultView } from "@/components/assessment/test-result";
import { COURSE_LABEL, type Course } from "@/lib/ai/draft";
import { assessmentBadge, buildViews, jobsFingerprint } from "@/lib/assessment/view";
import { LiveAssessments } from "@/components/assessment/live-status";

export const metadata = { title: "Homework" };
const TZ = "Asia/Tashkent";
const TONE: Record<string, Tone> = { not_started: "neutral", in_progress: "amber", submitted: "blue", reviewed: "green" };
const LABEL: Record<string, string> = { not_started: "Not started", in_progress: "In progress", submitted: "Submitted", reviewed: "Reviewed" };

/** The deadline as the form shows it, in Tashkent time. */
function dueParts(iso: string) {
  const [date, time] = new Date(iso).toLocaleString("sv-SE", { timeZone: TZ }).split(" ");
  return { date, time: time.slice(0, 5) };
}

export default async function HomeworkDetailPage({ params }: PageProps<"/homework/[id]">) {
  const { id } = await params;
  const { supabase, can, t, locale } = await requireAccess("/homework/[id]");
  const L = intlLocale(locale);
  const { data: h } = await supabase.from("homework")
    .select("id, due_at, assigned_at, note, group_id, assignment_id, exam, exam_parts, audience, withdrawn_at, withdrawn_reason, groups(name), assignments(title, skill, level, course, library_item_id, library_test_id, content)").eq("id", id).maybeSingle();
  if (!h) notFound();
  const [{ data: subs }, { data: keyRow }, { data: places }] = await Promise.all([
    supabase.from("submissions").select("id, student_id, status, score, feedback, answers, submitted_at, first_submitted_at, attempt, returned_at, return_note, reviewed_via, students(full_name)").eq("homework_id", id),
    supabase.from("homework").select("assignments(assignment_keys(answers))").eq("id", id).maybeSingle(),
    supabase.from("enrollments").select("student_id, students(full_name)").eq("group_id", h.group_id).eq("status", "active"),
  ]);
  const subIds = (subs ?? []).map((r) => r.id);
  // automatic assessment: what RLS lets this mentor see for these submissions
  const [{ data: jobs }, { data: versions }, { data: releases }, { data: asked }, { data: attempts }] = subIds.length ? await Promise.all([
    supabase.from("assessment_jobs").select("submission_id, status, hold_reason, last_error, requested_by, created_at").in("submission_id", subIds),
    supabase.from("submission_assessments").select("id, submission_id, version, source, band, final_score, flags, feedback, items, created_at, redacted_at, prompt_version, exam, by_criteria, based_on").in("submission_id", subIds),
    supabase.from("assessment_releases").select("id, submission_id, kind, assessment_id, supersedes, created_at").in("submission_id", subIds),
    supabase.from("submission_followups").select("submission_id, question_id, prompt").in("submission_id", subIds),
    supabase.from("submission_attempts").select("submission_id, attempt, answers, marks, score, band, feedback, submitted_at, return_note, audio_purged_at").in("submission_id", subIds),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const [{ data: weightRow }, { data: testRows }, { data: answerRow }] = await Promise.all([
    supabase.from("assignment_weights").select("objective_weight").eq("assignment_id", h.assignment_id).maybeSingle(),
    isObjective(testOf(h.exam)) ? supabase.rpc("homework_test_results", { p_homework: id }) : Promise.resolve({ data: null }),
    supabase.rpc("homework_answer_state", { p_homework: id }),
  ]);
  const shown = answerRow as AnswerState | null;   // null before 0108
  const testResults = (testRows ?? {}) as unknown as Record<string, TestResultView>;
  const views = buildViews(jobs ?? [], versions ?? [], releases ?? [], new Map((subs ?? []).map((s) => [s.id, s.returned_at])));
  const body = parseContent(h.assignments?.content);
  const questions = body.questions ?? [];
  const exam = testOf(body.exam);
  // speaking: only when a Jamy admin has switched it on (0091); without that function it is off
  const spoken = questions.some((q) => q.type === "speak");
  const speakingOn = spoken && (await supabase.rpc("speaking_ai_on")).data === true;
  // a beta release marks only the kinds of work this centre is in the beta for (0103); without that function, as before
  const beta = questions.some((q) => q.type === "open" || q.type === "speak") ? ((await supabase.rpc("homework_ai", { p_homework: h.id })).data as { on?: boolean } | null) : null;
  const aiOn = beta?.on !== false && aiConfigured(exam === "speaking" ? "speaking_exam" : exam === "writing" ? "writing_exam" : "homework_marking") && (!spoken || speakingOn);
  // signed links for spoken answers, per submission (storage RLS: staff and the group's teacher)
  const recordings = new Map(await Promise.all((subs ?? []).filter((r) => r.status === "submitted" || r.status === "reviewed")
    .map(async (r) => [r.id, await recordingLinks(supabase, questions, (r.answers ?? {}) as Answers)] as const)));
  // PostgREST may embed the one-to-one key as an object or a one-element array.
  const keyEmbed = (keyRow?.assignments as { assignment_keys?: { answers: unknown } | { answers: unknown }[] | null } | null)?.assignment_keys;
  const keyed = ((Array.isArray(keyEmbed) ? keyEmbed[0]?.answers : keyEmbed?.answers) ?? {}) as AnswerKey;
  const earlier = new Map(await Promise.all([...new Set((attempts ?? []).map((a) => a.submission_id))].map(async (sid) => {
    const list = (attempts ?? []).filter((a) => a.submission_id === sid);
    const heard = Object.fromEntries(await Promise.all(list.map(async (a) => [a.attempt, await recordingLinks(supabase, questions, (a.answers ?? {}) as Answers)] as const)));
    return [sid, { list, heard }] as const;
  })));
  // work for the whole group is also asked of whoever joined after it was set
  const joined = h.audience === "group" && !h.withdrawn_at ? (places ?? []).filter((e) => !(subs ?? []).some((s) => s.student_id === e.student_id)) : [];
  const here = new Set((places ?? []).map((e) => e.student_id));
  const rows = [...(subs ?? []), ...joined.map((e) => ({ id: `new-${e.student_id}`, student_id: e.student_id, status: "not_started" as const, score: null, feedback: null, answers: {}, submitted_at: null,
    first_submitted_at: null, attempt: 1, returned_at: null, return_note: null, reviewed_via: null, students: e.students }))].sort((a, b) => (a.students?.full_name ?? "").localeCompare(b.students?.full_name ?? ""));
  // Marking lives in the database, so the review dialog asks it rather than guessing.
  const graded = rows.filter((r) => r.status === "submitted" || r.status === "reviewed");
  const marksBySub = new Map(
    await Promise.all(graded.map(async (r) => [r.id, (await supabase.rpc("submission_marks", { p_submission: r.id })).data] as const)),
  );
  const done = rows.filter(handedIn).length;
  const scores = rows.map((r) => r.score).filter((s): s is number => s != null).map(Number);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const overdue = new Date(h.due_at).getTime() < Date.parse(new Date().toISOString());
  const fmt = (iso: string) => new Date(iso).toLocaleString(L, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const nq = questions.length;

  const checking = can("grade") && (jobs ?? []).some((j) => j.status === "pending" || j.status === "processing");

  return (
    <div className="space-y-5">
      {checking && <LiveAssessments homeworkId={id} fingerprint={jobsFingerprint(jobs ?? [])} />}
      <Link href="/homework" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Homework")}</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{h.assignments?.title}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {[h.groups?.name, exam && testName(exam, h.exam_parts, t), h.assignments && t(COURSE_LABEL[h.assignments.course as Course]), h.assignments?.level, h.audience === "students" && t("for {n} chosen students", { n: rows.length }), t("{n} questions", { n: nq }), t("due {date}", { date: fmt(h.due_at) })].filter(Boolean).join(" · ")}
        </p>
      </div>
      {!h.withdrawn_at && can("author") && (
        <div className="flex flex-wrap gap-2">
          <ChangeDialog id={h.id} {...dueParts(h.due_at)} note={h.note ?? ""} />
          <WithdrawDialog id={h.id} done={done} />
        </div>
      )}
      </div>
      {h.withdrawn_at && (
        <p className="rounded-[12px] bg-[#FBEEDC] px-4 py-3 text-[13px] text-[#9A5B1E]">
          {t("Withdrawn {date}. Nobody has to do it any more; what was handed in stays.", { date: fmt(h.withdrawn_at) })} {h.withdrawn_reason}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{t("Students")}</h2>
            <span className="text-[12.5px] text-muted-foreground">{t("{a}/{b} submitted", { a: done, b: rows.length })}</span>
          </div>
          {rows.length === 0 ? <p className="p-6 text-[13px] text-muted-foreground">{t(h.withdrawn_at ? "Nobody had handed it in when it was withdrawn." : "No students in this group yet.")}</p> : (
            <ul className="divide-y divide-border/50">
              {rows.map((r) => (
                <li key={r.id} className="px-5 py-3">
                 <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Avatar name={r.students?.full_name ?? "?"} size="sm" />
                  <span className="flex-1 text-[13.5px] font-medium">{r.students?.full_name}</span>
                  {r.submitted_at && <span className="hidden text-[11.5px] text-muted-foreground sm:block">{fmt(r.submitted_at)}{(r.first_submitted_at ?? r.submitted_at) > h.due_at && ` · ${t("late")}`}</span>}
                  {r.score != null && <span className="w-12 text-right text-[13px] font-semibold tabular-nums">{Math.round(Number(r.score))}%</span>}
                  {(() => { const b = assessmentBadge(r.status, views.get(r.id)); return b && <Badge tone={b.tone}>{t(b.label)}</Badge>; })()}
                  <Badge tone={isReturned(r) ? "amber" : r.status === "not_started" && overdue ? "red" : TONE[r.status]}>{t(isReturned(r) ? "Returned for correction" : r.status === "not_started" && overdue ? "Missed" : LABEL[r.status])}</Badge>
                  {(r.status === "submitted" || r.status === "reviewed") && can("grade") && (
                    <ReviewDialog ai={aiOn} submissionId={r.id} student={r.students?.full_name ?? ""} questions={asAsked(questions, (asked ?? []).filter((x) => x.submission_id === r.id))} groups={body.groups}
                      answers={(r.answers ?? {}) as Answers} keyed={keyed} marks={(marksBySub.get(r.id) ?? {}) as Marks}
                      score={r.score != null ? Number(r.score) : null} feedback={r.feedback} reviewed={r.status === "reviewed"} recordings={recordings.get(r.id)}
                      assessment={views.get(r.id)} material={!!body.passage?.trim() || questions.some((q) => q.data || q.image?.alt)} weight={weightRow?.objective_weight} course={h.assignments?.course} level={h.assignments?.level} byMentor={spoken && !speakingOn} />
                  )}
                  {isIn(r) && !h.exam && !h.withdrawn_at && here.has(r.student_id) && can("grade") && <ReturnDialog submissionId={r.id} homeworkId={h.id} student={r.students?.full_name ?? ""} />}
                 </div>
                 {testResults[r.id] && <div className="pl-10"><TestResult r={testResults[r.id]} t={t} /></div>}
                 {isReturned(r) && r.return_note && <p className="mt-1.5 whitespace-pre-line pl-10 text-[12.5px] text-muted-foreground"><span className="font-medium">{t("To correct:")}</span> {r.return_note}</p>}
                 {earlier.has(r.id) && <div className="mt-2 pl-10"><EarlierAttempts attempts={earlier.get(r.id)!.list} recordings={earlier.get(r.id)!.heard} questions={questions} groups={body.groups} t={t} when={fmt} /></div>}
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
          {shown && (shown.answers || shown.models) && (
            <Card className="p-5">
              <h2 className="text-[13.5px] font-semibold">{t("Right answers")}</h2>
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">{!shown.closed
                ? t("Students see their score, not the right answers. You can show the answers after the deadline, or when everyone has handed in.")
                : shown.answers && shown.answers_at ? (shown.by_rule ? t("Students see the right answers.") : t("Students see the right answers since {date}.", { date: fmt(shown.answers_at) }))
                : t("Students don't see the right answers yet.")}</p>
              {shown.closed && can("grade") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {shown.answers && <ShowAnswersDialog id={h.id} what="answers" shown={!!shown.answers_at} state={shown} />}
                  {shown.models && <ShowAnswersDialog id={h.id} what="models" shown={!!shown.models_at} state={shown} />}
                </div>
              )}
              {shown.models && <p className="mt-3 text-[12.5px] text-muted-foreground">{t(shown.models_at && shown.closed ? "Students see the model answers." : "Only teachers see the model answers.")}</p>}
            </Card>
          )}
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
