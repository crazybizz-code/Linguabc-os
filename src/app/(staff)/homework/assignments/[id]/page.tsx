import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, type Tone } from "@/components/ui/primitives";
import { TeacherNotes, type StaffNotes } from "@/components/library/set-view";
import { QuestionList } from "@/components/questions/question-list";
import { content as parseContent, type AnswerKey } from "@/lib/questions";
import { todayISO } from "@/lib/dates";
import { AUDIO_BUCKET } from "@/lib/homework/files";
import { HomeworkFiles, SignedAudio } from "@/components/homework/signed";
import { AssignDialog } from "../../library/[id]/assign";
import { assignAssignment } from "../../../actions";
import { ApproveButton } from "./approve";
import { ArchiveButton } from "./archive";
import { groupsToAssign } from "@/lib/homework/groups";
import { buttonSecondary } from "@/components/ui/primitives";
import { WeightControl } from "./weight";
import { COURSE_LABEL, type Course } from "@/lib/ai/draft";
import { examParts, testMinutes, testName, testOf } from "@/lib/exams";
import { subjectiveMarks } from "@/lib/assessment/score";
import { clipCount } from "@/lib/speaking-exam/examiner";
import { ExaminerVoice } from "./examiner";

export const metadata = { title: "Assignment" };
export const maxDuration = 120;   // recording the examiner's voice
const TONE: Record<string, Tone> = { draft: "neutral", pending_approval: "amber", approved: "green", archived: "neutral" };
const LABEL: Record<string, string> = { draft: "Draft", pending_approval: "Waiting for approval", approved: "Approved", archived: "Archived" };
const SOURCE: Record<string, string> = { upload: "Uploaded worksheet", ai: "Created with AI", library: "Jamy library" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default async function AssignmentPage({ params }: PageProps<"/homework/assignments/[id]">) {
  const { id } = await params;
  const { supabase, workspace, can, t } = await requireAccess("/homework/assignments/[id]");
  const [{ data: a }, { data: key }, groups, { data: weightRow }] = await Promise.all([
    supabase.from("assignments").select("id, title, skill, mixed, level, course, source, status, created_by, content, library_item_id").eq("id", id).eq("center_id", workspace.centerId).maybeSingle(),
    supabase.from("assignment_keys").select("answers, transcript, staff_notes").eq("assignment_id", id).maybeSingle(),
    can("author") ? groupsToAssign(supabase, workspace.centerId) : [],
    supabase.from("assignment_weights").select("objective_weight").eq("assignment_id", id).maybeSingle(),
  ]);
  if (!a) notFound();
  const body = parseContent(a.content);
  const answers = (key?.answers ?? {}) as AnswerKey;
  const text = body.passage ?? key?.transcript, script = body.passage && a.mixed ? key?.transcript : null;   // mixed homework has both
  const qs = body.questions ?? [];
  const subjective = qs.filter((q) => q.type === "open" || q.type === "speak").reduce((n, q) => n + subjectiveMarks(q.marks), 0);
  // auto-marked questions usually count 1 each (multi: one per correct option); an estimate for the label only
  const objective = qs.filter((q) => q.type !== "open" && q.type !== "speak")
    .reduce((n, q) => n + (q.type === "multi" ? Math.max(2, q.select ?? 2) : 1), 0);
  const exam = testOf(body.exam);
  const own = a.source !== "library";
  const mayEdit = own && can("author") && (can("approve") || a.created_by === workspace.membershipId);
  const editor = `/homework/new/${exam ? "exam" : "write"}`;
  const voice = exam === "speaking" && can("author") ? await clipCount(supabase, workspace.centerId, qs) : null;
  const due = new Date(`${todayISO()}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 3);

  return (
    <div className="space-y-5">
      <Link href="/homework?tab=assignments" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Assignments")}</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            <Badge tone={TONE[a.status]}>{t(LABEL[a.status])}</Badge>
            {[exam && testName(exam, examParts(body.questions ?? []), t), t(SOURCE[a.source]), t(COURSE_LABEL[a.course as Course]), t(cap(a.mixed ? "mixed" : a.skill)), a.level].filter(Boolean).join(" · ")}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.03em]">{a.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {mayEdit && a.status !== "archived" && <Link href={`${editor}?edit=${a.id}`} className={buttonSecondary}>{t("Edit")}</Link>}
        {own && key && can("author") && <Link href={`${editor}?copy=${a.id}`} className={buttonSecondary}>{t("Duplicate")}</Link>}
        {mayEdit && <ArchiveButton id={a.id} archived={a.status === "archived"} />}
        {a.status === "approved" && can("author") && <AssignDialog itemId={a.id} field="assignment_id" action={assignAssignment} groups={groups} defaultDue={due.toISOString().slice(0, 10)} />}
        {a.status === "pending_approval" && can("approve") && <ApproveButton id={a.id} />}
        </div>
      </div>
      {a.status === "pending_approval" && !can("approve") && (
        <p className="rounded-[12px] bg-[#FBEEDC] px-4 py-3 text-[13px] text-[#9A5B1E]">{t("A manager will review this assignment. Once approved you can set it for your groups.")}</p>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Card className="p-6">
          {body.library_audio ? <div className="mb-4"><SignedAudio bucket="library-audio" path={body.library_audio} /></div> : body.audio_path ? <div className="mb-4"><SignedAudio bucket={AUDIO_BUCKET} path={body.audio_path} /></div> : body.audio_url && <audio controls preload="none" src={body.audio_url} className="mb-4 w-full" />}
          {body.files && <div className="mb-4"><HomeworkFiles files={body.files} /></div>}
          {key?.transcript && !script && <p className="mb-2 text-[12px] text-muted-foreground">{t("Script — students see it only together with the right answers.")}</p>}
          {body.sections && exam && <p className="mb-4 text-[13px] text-muted-foreground">{t(exam === "listening" ? "The students take it in the test screen, {n} minutes on the clock. Each part is played once." : "The students take it in the test screen, {n} minutes on the clock.", { n: testMinutes(exam, null) })}</p>}
          {body.sections?.map((s) => (
            <section key={s.id} className="mb-5 space-y-3">
              <h2 className="text-[15px] font-semibold">{s.title}</h2>
              {s.audio_path && <SignedAudio bucket="library-audio" path={s.audio_path} />}
              {s.passage && <div className="library-prose max-h-[480px] overflow-y-auto whitespace-pre-line rounded-[12px] bg-white/60 p-4">{s.passage}</div>}
            </section>
          ))}
          {script && <details className="mb-4"><summary className="cursor-pointer text-[12px] text-muted-foreground">{t("Script — students see it only together with the right answers.")}</summary><div className="library-prose mt-2 whitespace-pre-line">{script}</div></details>}
          {text ? <div className="library-prose whitespace-pre-line">{text}</div>
            : body.sections ? null : exam ? <p className="text-[13px] text-muted-foreground">{t(exam === "speaking" ? "The student takes this in the test screen: each question is read aloud, the answers are recorded and cannot be repeated."
              : "The student takes this in the test screen, with {n} minutes on the clock.", { n: testMinutes(exam, examParts(qs)) })}</p>
            : !body.audio_url && !body.audio_path && !body.library_audio && !body.files && <p className="text-[13px] text-muted-foreground">{t("No text — questions only.")}</p>}
        </Card>
        <div className="space-y-5">
        <TeacherNotes notes={key?.staff_notes as StaffNotes | undefined} content={a.content} t={t} />
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Questions")}</h2>
          <p className="mb-3 text-[12px] text-muted-foreground">{t("Correct answers are shown to staff only.")}</p>
          <QuestionList questions={body.questions ?? []} groups={body.groups} answerKey={answers} t={t} />
          {voice && <ExaminerVoice assignmentId={a.id} made={voice.made} of={voice.of}
            blocked={a.status !== "approved" ? "It can be recorded once the test is approved." : voice.ready ? null : "Recording is not set up for this centre yet. The test works without it."} />}
          {subjective > 0 && objective > 0 && can("author") && (
            <div className="mt-4 border-t border-border/60 pt-4">
              <h3 className="mb-2 text-[13px] font-semibold">{t("How the score is made")}</h3>
              <WeightControl assignmentId={a.id} weight={weightRow?.objective_weight ?? null} objectiveMarks={objective} subjectiveMarks={subjective} />
            </div>
          )}
        </Card>
        </div>
      </div>
    </div>
  );
}
