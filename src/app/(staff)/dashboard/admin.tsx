import Link from "next/link";
import { ArrowUpRight, CalendarDays, ClipboardCheck, Inbox, Users, Wallet } from "lucide-react";
import type { StaffContext } from "@/lib/auth/current";
import { allRows } from "@/lib/supabase/paging";
import { Onboarding } from "@/components/centre/onboarding";
import { CENTER_TZ, daysAgoISO, monthStartISO, nowMs, todayISO } from "@/lib/dates";
import { Badge, Card, PageHeader, StatCard, buttonPrimary, buttonSecondary, formatUZS } from "@/components/ui/primitives";

const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: CENTER_TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * The administrator's day: today's lessons and their attendance, leads to
 * follow up, money to collect and pending invitations. Academic results are
 * read-only for admins (founder decision 3): a link to the academic overview,
 * no marking or approval.
 */
export async function AdminDashboard({ ctx }: { ctx: StaffContext }) {
  const { supabase, workspace, t } = ctx;
  const center = workspace.centerId;
  const today = todayISO();
  const monthStart = monthStartISO();
  const dayStart = new Date(`${today}T00:00:00+05:00`).toISOString(); // Asia/Tashkent, no DST
  const dayEnd = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
  const weekAgo = daysAgoISO(7);

  const [lessons, groups, mentors, followUps, newLeads, invoices, students, invites] = await Promise.all([
    supabase.from("lessons").select("id, group_id, mentor_id, starts_at, status").eq("center_id", center)
      .gte("starts_at", dayStart).lt("starts_at", dayEnd).neq("status", "cancelled").order("starts_at"),
    supabase.from("group_overview").select("id, name").eq("center_id", center),
    supabase.from("memberships").select("id, full_name").eq("center_id", center).in("role", ["mentor", "academic_manager", "owner"]),
    supabase.from("leads").select("id, full_name, stage, next_follow_up_on").eq("center_id", center)
      .not("stage", "in", "(enrolled,lost)").lte("next_follow_up_on", today).order("next_follow_up_on").limit(6),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("center_id", center).gte("created_at", weekAgo),
    allRows((from, to) => supabase.from("invoice_balances").select("amount, paid, balance, payment_status").eq("center_id", center)
      .eq("period", monthStart).order("id").range(from, to)),
    allRows((from, to) => supabase.from("student_overview").select("id, status, joined_on").eq("center_id", center).order("id").range(from, to)),
    supabase.from("memberships").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "invited"),
  ]);

  const lessonIds = (lessons.data ?? []).map((l) => l.id);
  const marked = lessonIds.length
    ? await supabase.from("attendance_records").select("lesson_id").eq("center_id", center).in("lesson_id", lessonIds)
    : { data: [] as { lesson_id: string }[] };
  const markedSet = new Set((marked.data ?? []).map((r) => r.lesson_id));
  const groupName = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
  const mentorName = new Map((mentors.data ?? []).map((m) => [m.id, m.full_name]));
  const now = nowMs();
  const toMark = (lessons.data ?? []).filter((l) => Date.parse(l.starts_at) <= now && !markedSet.has(l.id)).length;

  const inv = invoices.data ?? [];
  const billed = inv.reduce((a, i) => a + Number(i.amount), 0);
  const collected = inv.reduce((a, i) => a + Number(i.paid), 0);
  const outstanding = inv.filter((i) => i.payment_status !== "paid" && i.payment_status !== "void").reduce((a, i) => a + Number(i.balance), 0);
  const overdue = inv.filter((i) => i.payment_status === "overdue").length;
  const st = students.data ?? [];
  const active = st.filter((s) => s.status === "active").length;
  const joined = st.filter((s) => (s.joined_on ?? "") >= monthStart).length;

  return (
    <div className="space-y-7">
      <PageHeader eyebrow={`${t("Administrator")} · ${t("Today")}`} title={workspace.centerName}
        description={t("Today's lessons and attendance, leads to call, payments to collect and invitations to finish.")}
        actions={<>
          <Link href="/leads" className={buttonSecondary}><Inbox className="h-4 w-4" strokeWidth={1.8} /> {t("Leads")}</Link>
          <Link href="/students" className={buttonPrimary}>{t("Students")} <ArrowUpRight className="h-4 w-4" /></Link>
        </>} />

      <Onboarding ctx={ctx} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Lessons today")} value={(lessons.data ?? []).length} hint={t("{n} still to mark", { n: toMark })} icon={CalendarDays} />
        <StatCard label={t("Follow-ups due")} value={(followUps.data ?? []).length} hint={t("{n} new leads this week", { n: newLeads.count ?? 0 })} icon={Inbox} />
        <StatCard label={t("Collected this month")} value={formatUZS(collected)} hint={t("{p}% of {amount} billed", { p: billed ? Math.round((100 * collected) / billed) : 0, amount: formatUZS(billed) })} icon={Wallet} />
        <StatCard label={t("Active students")} value={active} hint={t("{n} joined this month", { n: joined })} icon={Users} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{t("Today's lessons")}</h2>
            <Link href="/attendance" className="text-[12.5px] font-medium text-[#12392B] underline-offset-2 hover:underline">{t("Attendance")}</Link>
          </div>
          {(lessons.data ?? []).length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No lessons today.")}</p>
          ) : (
            <ul className="divide-y divide-border/50 text-[13px]">
              {(lessons.data ?? []).map((l) => {
                const done = markedSet.has(l.id);
                const started = Date.parse(l.starts_at) <= now;
                return (
                  <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{time(l.starts_at)}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{groupName.get(l.group_id) ?? "—"}</span>
                    <span className="hidden truncate text-muted-foreground sm:block">{l.mentor_id ? mentorName.get(l.mentor_id) ?? "" : ""}</span>
                    {done ? <Badge tone="green">{t("Marked")}</Badge> : started
                      ? <Link href={`/attendance/${l.id}`}><Badge tone="amber">{t("Mark attendance")}</Badge></Link>
                      : <Badge tone="neutral">{t("Later")}</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
              <h2 className="text-[15px] font-semibold">{t("Leads to call")}</h2>
              <Link href="/leads" className="text-[12.5px] font-medium text-[#12392B] underline-offset-2 hover:underline">{t("All leads")}</Link>
            </div>
            {(followUps.data ?? []).length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No follow-ups due.")}</p> : (
              <ul className="divide-y divide-border/50 text-[13px]">
                {(followUps.data ?? []).map((l) => (
                  <li key={l.id}><Link href={`/leads/${l.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-white/50">
                    <span className="truncate font-medium">{l.full_name}</span>
                    <span className="shrink-0 text-[12px] text-muted-foreground">{l.next_follow_up_on}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold">{t("Money and invitations")}</h2>
            <dl className="mt-3 divide-y divide-border/60 text-[12.5px]">
              <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t("Outstanding")}</dt><dd className="font-medium">{formatUZS(outstanding)}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t("Overdue invoices")}</dt><dd className={overdue ? "font-medium text-[#B4483D]" : "font-medium"}>{overdue}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted-foreground">{t("Invitations not yet accepted")}</dt><dd className="font-medium">{invites.count ?? 0}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/payments/debtors" className={buttonSecondary}>{t("Debtors")}</Link>
              <Link href="/academic" className={buttonSecondary}><ClipboardCheck className="h-4 w-4" strokeWidth={1.8} /> {t("Academic results")}</Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
