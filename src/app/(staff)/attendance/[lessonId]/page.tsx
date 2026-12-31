import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { inGroupOn, nowMs } from "@/lib/dates";
import { Card } from "@/components/ui/primitives";
import { AttendanceSheet } from "./sheet";
import { intlLocale } from "@/i18n";
import { linkFor } from "@/lib/learning";
import { LessonLinkForm } from "@/components/learning/live-forms";
import { StartClass } from "@/components/learning/start-class";

export const metadata = { title: "Mark attendance" };
const TZ = "Asia/Tashkent";

export default async function LessonAttendancePage({ params }: PageProps<"/attendance/[lessonId]">) {
  const { lessonId } = await params;
  const { supabase, can, t, locale } = await requireAccess("/attendance/[lessonId]");
  const { data: lesson } = await supabase.from("lessons").select("id, group_id, starts_at, ends_at, status, groups(name)").eq("id", lessonId).maybeSingle();
  if (!lesson) notFound();

  const lessonDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(lesson.starts_at));
  const [enrollments, records, live, joins] = await Promise.all([
    supabase.from("enrollments").select("student_id, start_date, end_date, status, students(full_name)").eq("group_id", lesson.group_id).lte("start_date", lessonDay),
    supabase.from("attendance_records").select("student_id, status").eq("lesson_id", lessonId),
    supabase.from("live_links").select("group_id, lesson_id, url").eq("group_id", lesson.group_id).or(`lesson_id.is.null,lesson_id.eq.${lesson.id}`),
    supabase.from("lesson_joins").select("student_id, first_joined_at").eq("lesson_id", lesson.id),
  ]);
  const own = (live.data ?? []).find((l) => l.lesson_id);
  const url = linkFor(live.data ?? [], lesson);
  const joined = Object.fromEntries((joins.data ?? []).map((j) => [j.student_id, new Date(j.first_joined_at).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })]));
  const over = Date.parse(lesson.ends_at) <= nowMs() || lesson.status === "cancelled";
  // Who was in the group that day, also if they have left since; the database refuses anyone else (0095).
  // A teacher can no longer read a student who left, so those stay with the office.
  const there = (enrollments.data ?? []).filter((e) => e.students && inGroupOn(e, lessonDay));
  const students = [...new Map(there.map((e) => [e.student_id, e])).values()]
    .map((e) => ({ id: e.student_id, name: e.students?.full_name ?? "—" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const initial = Object.fromEntries((records.data ?? []).filter((r) => students.some((s) => s.id === r.student_id)).map((r) => [r.student_id, r.status]));
  const when = new Date(lesson.starts_at).toLocaleString(intlLocale(locale), { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/attendance" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Attendance")}</Link>
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.03em]">{lesson.groups?.name}</h1>
        <p className="text-[13px] text-muted-foreground">{when}</p>
        {!over && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {url && <StartClass url={url} t={t} />}
            {can("live_links") && <LessonLinkForm lessonId={lesson.id} mode={!own ? "default" : own.url ? "link" : "classroom"} url={own?.url ?? null} />}
          </div>
        )}
        {(url || (joins.data ?? []).length > 0) && <p className="mt-2 text-[12px] text-muted-foreground">{t("Join times show when a student opened the link in Jamy. They do not mark attendance.")}</p>}
      </div>
      <Card className="overflow-hidden">
        <AttendanceSheet lessonId={lessonId} students={students} initial={initial} joined={joined} />
      </Card>
    </div>
  );
}
