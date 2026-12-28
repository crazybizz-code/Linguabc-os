import Link from "next/link";
import { CalendarCheck, ChevronRight } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { attendanceWindow, inGroupOn, todayISO } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { allRows } from "@/lib/supabase/paging";

export const metadata = { title: "Attendance" };
const TZ = "Asia/Tashkent";
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

export default async function AttendancePage() {
  const { supabase, workspace, t, locale } = await requireAccess("/attendance");
  const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(intlLocale(locale), { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
  const today = todayISO();
  const { now, from, to } = attendanceWindow();

  // RLS limits mentors to the groups they teach.
  const [lessons, groups, enrollments, marks] = await Promise.all([
    allRows((a, b) => supabase.from("lessons").select("id, group_id, starts_at, ends_at, status").eq("center_id", workspace.centerId)
      .neq("status", "cancelled").gte("starts_at", from).lte("starts_at", to).order("starts_at", { ascending: false }).order("id").range(a, b)),
    supabase.from("groups").select("id, name").eq("center_id", workspace.centerId),
    allRows((a, b) => supabase.from("enrollments").select("group_id, start_date, end_date, status").eq("center_id", workspace.centerId).or(`status.eq.active,end_date.gte.${dayKey(from)}`).order("id").range(a, b)),
    allRows((a, b) => supabase.from("attendance_records").select("lesson_id").eq("center_id", workspace.centerId).gte("marked_at", from).order("id").range(a, b)),
  ]);
  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
  const inGroup = new Map<string, NonNullable<typeof enrollments.data>>();
  (enrollments.data ?? []).forEach((e) => inGroup.set(e.group_id, [...(inGroup.get(e.group_id) ?? []), e]));
  const marked = new Map<string, number>();
  (marks.data ?? []).forEach((m) => marked.set(m.lesson_id, (marked.get(m.lesson_id) ?? 0) + 1));

  const visible = (lessons.data ?? []).filter((l) => dayKey(l.starts_at) <= today);
  const byDay = new Map<string, typeof visible>();
  visible.forEach((l) => byDay.set(dayKey(l.starts_at), [...(byDay.get(dayKey(l.starts_at)) ?? []), l]));
  const days = [...byDay.keys()].sort().reverse();

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Daily operations")} title={t("Attendance")} description={t("Today's lessons first. Open a lesson to mark who came — it takes a few taps per student.")} />
      {days.length === 0 ? (
        <Card><EmptyState icon={CalendarCheck} title={t("No lessons yet")} description={t("Lessons appear here once a group has a weekly schedule. Create a group on the Groups page.")} /></Card>
      ) : (
        days.map((d) => (
          <section key={d}>
            <h2 className="mb-2.5 text-[13px] font-semibold text-[#3B4A42]">{d === today ? t("Today") : fmtDay(byDay.get(d)![0].starts_at)}</h2>
            <Card className="divide-y divide-border/60 overflow-hidden">
              {byDay.get(d)!.sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((l) => {
                const total = (inGroup.get(l.group_id) ?? []).filter((e) => inGroupOn(e, dayKey(l.starts_at))).length;
                const done = marked.get(l.id) ?? 0;
                const started = new Date(l.starts_at).getTime() <= now + 3600000;
                return (
                  <Link key={l.id} href={started ? `/attendance/${l.id}` : "#"} aria-disabled={!started}
                    className={`flex items-center gap-4 px-5 py-3.5 ${started ? "hover:bg-white/60" : "pointer-events-none opacity-60"}`}>
                    <div className="w-[92px] text-[13px] font-medium tabular-nums">{fmtTime(l.starts_at)}–{fmtTime(l.ends_at)}</div>
                    <div className="flex-1">
                      <p className="text-[13.5px] font-medium">{groupName.get(l.group_id) ?? t("Group")}</p>
                      <p className="text-[11.5px] text-muted-foreground">{t("{n} students", { n: total })}</p>
                    </div>
                    {done > 0 && done >= total ? <Badge tone="green">{t("Marked")}</Badge> : done > 0 ? <Badge tone="amber">{t("{a}/{b} marked", { a: done, b: total })}</Badge> : started ? <Badge tone="red">{t("Not marked")}</Badge> : <Badge tone="neutral">{t("Later today")}</Badge>}
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                );
              })}
            </Card>
          </section>
        ))
      )}
    </div>
  );
}
