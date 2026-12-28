import Link from "next/link";
import { ArrowUpRight, BarChart3, BookOpen, ClipboardCheck, ClipboardList, GraduationCap } from "lucide-react";
import type { StaffContext } from "@/lib/auth/current";
import { allRows } from "@/lib/supabase/paging";
import { CENTER_TZ } from "@/lib/dates";
import { Badge, Card, PageHeader, StatCard, buttonPrimary, buttonSecondary } from "@/components/ui/primitives";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: CENTER_TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * The academic manager's department view (founder decision 1): mentors'
 * assignments to approve, the marking queue per mentor, mock sessions coming
 * up, and the centre's band level. Actions open the existing homework and
 * mock pages, where the academic manager approves and marks.
 */
export async function AcademicDashboard({ ctx }: { ctx: StaffContext }) {
  const { supabase, workspace, t } = ctx;
  const center = workspace.centerId;
  const now = new Date();
  const inTwoWeeks = new Date(now.getTime() + 14 * 86_400_000).toISOString();

  const [approvals, mentors, groups, homework, waiting, mocks, scores] = await Promise.all([
    supabase.from("assignments").select("id, title, skill, created_by, created_at").eq("center_id", center).eq("status", "pending_approval")
      .order("created_at").limit(8),
    supabase.from("memberships").select("id, full_name").eq("center_id", center).in("role", ["mentor", "academic_manager", "owner"]),
    supabase.from("group_overview").select("id, name, mentor_id, student_count").eq("center_id", center).eq("status", "active"),
    allRows((from, to) => supabase.from("homework").select("id, group_id").eq("center_id", center).order("id").range(from, to)),
    allRows((from, to) => supabase.from("submissions").select("id, homework_id, submitted_at").eq("center_id", center).eq("status", "submitted")
      .order("id").range(from, to)),
    supabase.from("mock_sessions").select("id, name, scheduled_at, examiner_id, group_id, status").eq("center_id", center)
      .in("status", ["scheduled", "in_progress"]).lte("scheduled_at", inTwoWeeks).order("scheduled_at").limit(8),
    allRows((from, to) => supabase.from("mock_result_scores").select("overall_band").eq("center_id", center).eq("status", "completed").order("id").range(from, to)),
  ]);

  const name = new Map((mentors.data ?? []).map((m) => [m.id, m.full_name]));
  const groupOf = new Map((homework.data ?? []).map((h) => [h.id, h.group_id]));
  const mentorOfGroup = new Map((groups.data ?? []).map((g) => [g.id, g.mentor_id]));
  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
  const queue = new Map<string, { n: number; oldest: string | null }>();
  for (const s of waiting.data ?? []) {
    const m = mentorOfGroup.get(groupOf.get(s.homework_id) ?? "") ?? "none";
    const q = queue.get(m) ?? { n: 0, oldest: null };
    q.n++;
    if (s.submitted_at && (!q.oldest || s.submitted_at < q.oldest)) q.oldest = s.submitted_at;
    queue.set(m, q);
  }
  const byMentor = [...queue.entries()].sort((a, b) => b[1].n - a[1].n);
  const bands = (scores.data ?? []).map((s) => Number(s.overall_band)).filter((b) => b > 0 && !Number.isNaN(b));
  const avgBand = bands.length ? (bands.reduce((a, b) => a + b, 0) / bands.length).toFixed(1) : "—";
  const days = (iso: string | null) => (iso ? Math.floor((now.getTime() - Date.parse(iso)) / 86_400_000) : 0);

  return (
    <div className="space-y-7">
      <PageHeader eyebrow={`${t("Academic manager")} · ${t("Academic department")}`} title={workspace.centerName}
        description={t("Approvals, the marking queue, mock exams and results across every group.")}
        actions={<>
          <Link href="/academic" className={buttonSecondary}>{t("Academic overview")}</Link>
          <Link href="/homework" className={buttonPrimary}>{t("Homework")} <ArrowUpRight className="h-4 w-4" /></Link>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Waiting for approval")} value={(approvals.data ?? []).length} hint={t("assignments by mentors")} icon={BookOpen} />
        <StatCard label={t("Homework to mark")} value={(waiting.data ?? []).length} hint={t("handed in, not yet marked")} icon={ClipboardCheck} />
        <StatCard label={t("Mocks in the next two weeks")} value={(mocks.data ?? []).length} hint={t("scheduled or running")} icon={ClipboardList} />
        <StatCard label={t("Average practice band")} value={avgBand} hint={t("completed mocks")} icon={BarChart3} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{t("Assignments to approve")}</h2>
          {(approvals.data ?? []).length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("Nothing waiting for approval.")}</p> : (
            <ul className="divide-y divide-border/50 text-[13px]">
              {(approvals.data ?? []).map((a) => (
                <li key={a.id}><Link href={`/homework/assignments/${a.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-white/50">
                  <span className="min-w-0 truncate"><span className="font-medium">{a.title || t("Untitled assignment")}</span>
                    <span className="text-muted-foreground"> · {a.created_by ? name.get(a.created_by) ?? "" : ""}</span></span>
                  <Badge tone="amber">{t("Review")}</Badge>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{t("Marking queue by mentor")}</h2>
          {byMentor.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No homework waiting to be marked.")}</p> : (
            <ul className="divide-y divide-border/50 text-[13px]">
              {byMentor.map(([m, q]) => (
                <li key={m} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <span className="flex min-w-0 items-center gap-2 truncate"><GraduationCap className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                    {m === "none" ? t("No mentor") : name.get(m) ?? t("Former member")}</span>
                  <span className="shrink-0 tabular-nums">
                    {q.n} <span className="text-muted-foreground">· {t("oldest {n} days", { n: days(q.oldest) })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">{t("Mock exams coming up")}</h2>
          <Link href="/mocks" className="text-[12.5px] font-medium text-[#12392B] underline-offset-2 hover:underline">{t("Mocks")}</Link>
        </div>
        {(mocks.data ?? []).length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No mock exams in the next two weeks.")}</p> : (
          <ul className="divide-y divide-border/50 text-[13px]">
            {(mocks.data ?? []).map((m) => (
              <li key={m.id}><Link href={`/mocks/${m.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 hover:bg-white/50">
                <span className="font-medium">{m.name}</span>
                <span className="text-muted-foreground">{m.group_id ? groupName.get(m.group_id) ?? "" : ""}{m.examiner_id ? ` · ${name.get(m.examiner_id) ?? ""}` : ""}</span>
                <span className="tabular-nums text-muted-foreground">{m.scheduled_at ? when(m.scheduled_at) : "—"}</span>
              </Link></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
