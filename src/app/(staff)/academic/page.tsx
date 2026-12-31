import Link from "next/link";
import { ArrowUpRight, BarChart3, BookOpen, CheckCircle2, ClipboardList, GraduationCap, PenLine, TrendingUp } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { daysAgoISO } from "@/lib/dates";
import { academicStats, mean, SKILLS } from "@/lib/academic/stats";
import { Card, PageHeader, StatCard, buttonSecondary, cn } from "@/components/ui/primitives";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Academic overview" };
const band = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(1));
const pct = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x)}%`);

/**
 * The owner's read-only view of teaching quality across the centre: results,
 * attendance and homework by group and by mentor, and where academic work is
 * waiting. Running the academic side is the academic manager's and mentors' job.
 */
export default async function AcademicOverviewPage() {
  const { supabase, workspace, t } = await requireAccess("/academic");
  const center = workspace.centerId;
  const since = daysAgoISO(90);
  const [stats, mentors, pending, unreviewed, mocks] = await Promise.all([
    academicStats(supabase, center),
    supabase.from("memberships").select("id, full_name").eq("center_id", center).eq("role", "mentor").eq("status", "active").order("full_name"),
    supabase.from("assignments").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "pending_approval"),
    supabase.from("submissions").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "submitted").is("score", null),
    supabase.from("mock_sessions").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "completed").gte("scheduled_at", since),
  ]);

  const latest = [...stats.latest.values()];
  const active = [...stats.student.values()].filter((s) => s.status === "active");
  const profile = SKILLS.map((s) => ({ skill: s, avg: mean(latest.map((l) => l[s])) }));
  const att = mean(active.map((s) => stats.attendanceOf(s.id!)));
  const hw = mean(active.map((s) => stats.homeworkOf(s.id!)));
  const overall = mean(latest.map((l) => l.overall));
  const rising = latest.filter((l) => l.overall != null && l.previous != null && l.overall > l.previous).length;
  const falling = latest.filter((l) => l.overall != null && l.previous != null && l.overall < l.previous).length;

  const mentorName = new Map((mentors.data ?? []).map((m) => [m.id, m.full_name]));
  const byMentor = (mentors.data ?? []).map((m) => {
    const gs = stats.groups.filter((g) => g.mentorId === m.id);
    const ids = gs.flatMap((g) => g.studentIds);
    return {
      id: m.id, name: m.full_name, groups: gs.length, students: ids.length,
      attendance: mean(ids.map(stats.attendanceOf)), homework: mean(ids.map(stats.homeworkOf)),
      band: mean(ids.map((s) => stats.latest.get(s)?.overall)),
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Owner · read-only")} title={t("Academic overview")}
        description={t("Teaching quality across the centre: results, attendance and homework by group and by mentor.")}
        actions={<>
          <Link href="/mentors" className={buttonSecondary}><GraduationCap className="h-4 w-4" strokeWidth={1.8} /> {t("Mentors")}</Link>
          <Link href="/analytics" className={buttonSecondary}>{t("Detailed analytics")} <ArrowUpRight className="h-4 w-4" /></Link>
        </>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label={t("Average practice band")} value={band(overall)} hint={t("latest mock · {n} students", { n: latest.length })} icon={BarChart3} />
        <StatCard label={t("Band trend")} value={`↑${rising} ↓${falling}`} hint={t("since the previous mock")} icon={TrendingUp} />
        <StatCard label={t("Attendance")} value={pct(att)} hint={t("{n} active students", { n: active.length })} icon={CheckCircle2} />
        <StatCard label={t("Homework done")} value={pct(hw)} hint={t("of homework set")} icon={BookOpen} />
        <StatCard label={t("Mocks completed")} value={mocks.count ?? 0} hint={t("last 90 days")} icon={ClipboardList} />
        <StatCard label={t("Waiting")} value={(pending.count ?? 0) + (unreviewed.count ?? 0)}
          hint={t("{a} to approve · {b} to review", { a: pending.count ?? 0, b: unreviewed.count ?? 0 })} icon={PenLine} />
      </div>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">{t("Skill profile")}</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {profile.map((p) => (
            <div key={p.skill} className="rounded-[14px] border border-border/70 bg-white/50 px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t(p.skill[0].toUpperCase() + p.skill.slice(1))}</p>
              <p className="mt-1 text-[24px] font-semibold tracking-[-0.03em]">{band(p.avg)}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F5ECE8]"><div className="h-full rounded-full bg-[#12392B]" style={{ width: `${((p.avg ?? 0) / 9) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-border/60 px-5 py-4 text-[15px] font-semibold">{t("By mentor")}</h2>
        <div className="overflow-x-auto">
          <CardTable className="w-full min-w-[680px] text-left text-[12.5px]">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Mentor", "Groups", "Students", "Attendance", "Homework done", "Average band"].map((h) => <th key={h} className="px-4 py-3 font-medium first:pl-5">{t(h)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {byMentor.length === 0 ? <tr><td colSpan={6} className="px-5 py-4 text-muted-foreground">{t("No mentors yet.")}</td></tr> : byMentor.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 pl-5 pr-4 font-medium">{m.name}</td>
                  <td className="px-4 py-3">{m.groups}</td>
                  <td className="px-4 py-3">{m.students}</td>
                  <td className={cn("px-4 py-3", m.attendance != null && m.attendance < 75 && "text-[#B4483D]")}>{pct(m.attendance)}</td>
                  <td className={cn("px-4 py-3", m.homework != null && m.homework < 60 && "text-[#B4483D]")}>{pct(m.homework)}</td>
                  <td className="px-4 py-3 font-medium">{band(m.band)}</td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-border/60 px-5 py-4 text-[15px] font-semibold">{t("By group")}</h2>
        <div className="overflow-x-auto">
          <CardTable className="w-full min-w-[720px] text-left text-[12.5px]">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Group", "Mentor", "Students", "Attendance", "Homework done", "Average band"].map((h) => <th key={h} className="px-4 py-3 font-medium first:pl-5">{t(h)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {stats.groups.length === 0 ? <tr><td colSpan={6} className="px-5 py-4 text-muted-foreground">{t("No groups yet.")}</td></tr> : stats.groups.map((g) => (
                <tr key={g.id} className="hover:bg-white/50">
                  <td className="py-3 pl-5 pr-4 font-medium"><Link href={`/groups/${g.id}`} className="hover:underline">{g.name}</Link></td>
                  <td className="px-4 py-3">{(g.mentorId && mentorName.get(g.mentorId)) || "—"}</td>
                  <td className="px-4 py-3">{g.students}</td>
                  <td className={cn("px-4 py-3", g.attendance != null && g.attendance < 75 && "text-[#B4483D]")}>{pct(g.attendance)}</td>
                  <td className={cn("px-4 py-3", g.homework != null && g.homework < 60 && "text-[#B4483D]")}>{pct(g.homework)}</td>
                  <td className="px-4 py-3 font-medium">{band(g.band.avg)}</td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      </Card>
    </div>
  );
}
