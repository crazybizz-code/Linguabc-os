import Link from "next/link";
import { ArrowUpRight, BarChart3, Building2, Check, ClipboardCheck, Cpu, GraduationCap, Layers, Target, Users } from "lucide-react";
import type { StaffContext } from "@/lib/auth/current";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { monthStartISO } from "@/lib/dates";
import type { T } from "@/i18n";
import { Card, PageHeader, Progress, StatCard, buttonPrimary, buttonSecondary, formatUZS, prettyNumbers } from "@/components/ui/primitives";
import { allRows } from "@/lib/supabase/paging";

export const metadata = { title: "Overview" };

function timeAgo(iso: string, t: T) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return t("{n}m ago", { n: Math.max(mins, 1) });
  const h = Math.round(mins / 60);
  if (h < 24) return t("{n}h ago", { n: h });
  return t("{n}d ago", { n: Math.round(h / 24) });
}

/**
 * The owner's landing page: the centre as a business (branches, collections,
 * enrolment), a read-only academic summary and this month's AI use. Running
 * teaching is the academic manager's and mentors' job (founder decisions).
 */
export async function OwnerDashboard({ ctx }: { ctx: StaffContext }) {
  const { supabase, workspace, t } = ctx;
  const isAdmin = true;
  const isStaff = true;
  const center = workspace.centerId;
  const monthStart = monthStartISO();

  const [branches, students, groups, mentors, courses, mocks, scores, activities, invoices, managers] = await Promise.all([
    supabase.from("branches").select("id, name").eq("center_id", center).eq("status", "active").order("name"),
    allRows((from, to) => supabase.from("student_overview").select("id, branch_id, status, attendance_pct, joined_on").eq("center_id", center).order("id").range(from, to)),
    supabase.from("group_overview").select("id, branch_id, mentor_id, capacity, student_count").eq("center_id", center).eq("status", "active"),
    supabase.from("memberships").select("id, status").eq("center_id", center).eq("role", "mentor"),
    supabase.from("courses").select("id").eq("center_id", center),
    allRows((from, to) => supabase.from("mock_sessions").select("status").eq("center_id", center).order("id").range(from, to)),
    allRows((from, to) => supabase.from("mock_result_scores").select("overall_band").eq("center_id", center).eq("status", "completed").order("id").range(from, to)),
    supabase.from("activities").select("id, title, detail, occurred_at, students(full_name)").eq("center_id", center).order("occurred_at", { ascending: false }).limit(6),
    isAdmin
      ? allRows((from, to) => supabase.from("invoice_balances").select("amount, paid, balance, payment_status").eq("center_id", center).eq("period", monthStart).order("id").range(from, to))
      : Promise.resolve({ data: null }),
    supabase.from("memberships").select("id").eq("center_id", center).in("role", ["admin", "academic_manager"]).neq("status", "suspended"),
  ]);
  const [awaitingReview, awaitingApproval, ai] = await Promise.all([
    supabase.from("submissions").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "submitted"),
    supabase.from("assignments").select("id", { count: "exact", head: true }).eq("center_id", center).eq("status", "pending_approval"),
    supabase.rpc("assessment_settings", { p_center: center }),
  ]);
  const aiPlan = (ai.data ?? null) as null | { enabled: boolean; configured: boolean; plan_name: string | null; spent_month_usd: number | null; budget_usd: number | null; used_month: number };

  const st = students.data ?? [];
  const gr = groups.data ?? [];
  const br = branches.data ?? [];
  const activeStudents = st.filter((s) => s.status === "active");
  const allMentors = (mentors.data ?? []).filter((m) => m.status !== "suspended");
  const invitedMentors = allMentors.filter((m) => m.status === "invited").length;
  const atCapacity = gr.filter((g) => g.capacity && (g.student_count ?? 0) >= g.capacity).length;
  const completedMocks = (mocks.data ?? []).filter((m) => m.status === "completed").length;
  const scheduledMocks = (mocks.data ?? []).filter((m) => m.status === "scheduled").length;
  // IELTS results only: Multilevel results have no band (Number(null) would count them as 0)
  const bands = (scores.data ?? []).filter((s) => s.overall_band != null).map((s) => Number(s.overall_band)).filter((b) => !Number.isNaN(b));
  const avgBand = bands.length ? (bands.reduce((a, b) => a + b, 0) / bands.length).toFixed(1) : "—";
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };

  const setup = [
    { done: br.length > 0, label: t("Add your first branch"), href: "/branches" },
    { done: (courses.data ?? []).length > 0, label: t("Create a course"), href: "/groups?tab=courses" },
    { done: (mentors.data ?? []).length > 0, label: t("Invite mentors"), href: "/staff" },
    { done: gr.length > 0, label: t("Create a group with its weekly schedule"), href: "/groups" },
    workspace.role === "owner"
      ? { done: (managers.data ?? []).length > 0, label: t("Invite an administrator to enrol students"), href: "/staff" }
      : { done: st.length > 0, label: t("Add students"), href: "/students" },
  ];
  const setupLeft = setup.filter((s) => !s.done).length;

  const inv = invoices.data ?? [];
  const billed = inv.reduce((a, i) => a + Number(i.amount), 0);
  const collected = inv.reduce((a, i) => a + Number(i.paid), 0);
  const outstanding = inv.filter((i) => i.payment_status !== "paid" && i.payment_status !== "void").reduce((a, i) => a + Number(i.balance), 0);
  const overdue = inv.filter((i) => i.payment_status === "overdue").length;
  const newThisMonth = st.filter((s) => (s.joined_on ?? "") >= monthStart).length;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={`${t(ROLE_LABEL[workspace.role])} · ${t("Centre overview")}`}
        title={workspace.centerName}
        description={t("{b} branches · {s} students · {m} mentors. How each branch is performing, and where a decision is needed.", { b: br.length, s: st.length, m: allMentors.length })}
        actions={
          isStaff && (
            <>
              <Link href="/branches" className={buttonSecondary}>
                <Building2 className="h-4 w-4" strokeWidth={1.8} /> {t("Branches")}
              </Link>
              {workspace.role === "owner" ? (
                <Link href="/payments" className={buttonPrimary}>
                  {t("Payments")} <ArrowUpRight className="h-4 w-4" />
                </Link>
              ) : (
                <Link href="/students" className={buttonPrimary}>
                  {t("Students")} <ArrowUpRight className="h-4 w-4" />
                </Link>
              )}
            </>
          )
        }
      />

      {isStaff && setupLeft > 0 && (
        <Card className="p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold">{t("Set up {name}", { name: workspace.centerName })}</h2>
            <span className="text-[12px] text-muted-foreground">{t("{a} of {b} done", { a: setup.length - setupLeft, b: setup.length })}</span>
          </div>
          <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {setup.map((s, i) => (
              <li key={s.label}>
                <Link
                  href={s.href}
                  className={`flex h-full items-start gap-2.5 rounded-[12px] border p-3 text-[12.5px] transition-colors ${
                    s.done ? "border-[#CFE0CB] bg-[#EEF4EB] text-[#3F6B4A]" : "border-border/70 bg-white/60 text-[#17211D] hover:border-[#12392B]/30"
                  }`}
                >
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ${s.done ? "bg-[#3F6B4A] text-white" : "bg-[#EFE6DF] text-[#3B4A42]"}`}>
                    {s.done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  </span>
                  {s.label}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label={t("Active students")} value={activeStudents.length} hint={t("of {n} enrolled", { n: st.length })} icon={Users} />
        <StatCard label={t("Mentors")} value={allMentors.length} hint={invitedMentors ? t("{n} yet to accept invite", { n: invitedMentors }) : t("teaching {n} groups", { n: gr.length })} icon={GraduationCap} />
        <StatCard label={t("Active groups")} value={gr.length} hint={t("{n} at capacity", { n: atCapacity })} icon={Layers} />
        <StatCard label={t("Mocks completed")} value={completedMocks} hint={t("{n} scheduled", { n: scheduledMocks })} icon={Target} />
        <StatCard label={t("Average band")} value={avgBand} hint={t("across all students")} icon={BarChart3} />
      </div>

      {br.length > 0 && (
        <section>
          <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{t("Branch performance")}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("Each branch as its own business — its groups, mentors and students.")}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {br.map((b) => {
              const bs = st.filter((s) => s.branch_id === b.id);
              const bg = gr.filter((g) => g.branch_id === b.id);
              const bm = new Set(bg.map((g) => g.mentor_id).filter(Boolean)).size;
              const att = avg(bs.map((s) => s.attendance_pct));
              const active = bs.length ? Math.round((100 * bs.filter((s) => s.status === "active").length) / bs.length) : 0;
              const attention = bs.filter((s) => s.attendance_pct != null && s.attendance_pct < 85).length;
              return (
                <Card key={b.id} className="p-5">
                  <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("Branch")}</p>
                  <h3 className="mt-1 text-[17px] font-semibold tracking-[-0.02em]">{b.name}</h3>
                  <div className="mt-4 flex items-end justify-between">
                    <div>
                      <p className="text-[30px] font-semibold leading-none tracking-[-0.03em]">{bs.length}</p>
                      <p className="mt-1.5 text-[12px] text-muted-foreground">{t("students · {p}% active", { p: active })}</p>
                    </div>
                    <div className="text-right text-[12px] text-muted-foreground">
                      <p><span className="text-[#17211D]">{bm}</span> {t("mentors")}</p>
                      <p><span className="text-[#17211D]">{bg.length}</span> {t("groups")}</p>
                    </div>
                  </div>
                  <div className="mt-5 flex justify-between text-[12px]">
                    <span className="text-muted-foreground">{t("Attendance")}</span>
                    <span className="font-medium">{att == null ? "—" : `${att}%`}</span>
                  </div>
                  <div className="mt-2"><Progress value={att} /></div>
                  {attention > 0 && <p className="mt-3 text-[12px] text-[#9A5B1E]">{t("{n} need attention", { n: attention })}</p>}
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Recent activity")}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("What the centre recorded lately, across every module.")}</p>
          {(activities.data ?? []).length === 0 ? (
            <p className="mt-6 rounded-[12px] bg-[#F5ECE8]/70 p-4 text-[12.5px] text-muted-foreground">
              {t("Nothing yet. Enrolments, attendance, payments and homework will appear here as they happen.")}
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border/60">
              {(activities.data ?? []).map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="flex gap-3">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#5F6B66]" />
                    <div>
                      <p className="text-[13px] font-medium">{t(a.title)}</p>
                      <p className="text-[12px] text-muted-foreground">
                        {a.students?.full_name}
                        {a.detail ? ` · ${prettyNumbers(a.detail)}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11.5px] text-muted-foreground">{timeAgo(a.occurred_at, t)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {isAdmin && (
          <Card className="p-5">
            <h2 className="text-[15px] font-semibold">{t("Business snapshot")}</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("Collections and enrolment this month.")}</p>
            <div className="mt-4 rounded-[14px] bg-[#F5ECE8]/70 p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[12.5px] text-muted-foreground">{t("Collected")}</span>
                <span className="text-[19px] font-semibold tracking-[-0.02em]">{formatUZS(collected)}</span>
              </div>
              <div className="mt-3"><Progress value={billed ? (100 * collected) / billed : 0} /></div>
              <p className="mt-2 text-[11.5px] text-muted-foreground">
                {t("{p}% of {amount} billed", { p: billed ? Math.round((100 * collected) / billed) : 0, amount: formatUZS(billed) })}
              </p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className={`rounded-[14px] border p-4 ${overdue ? "border-[#F0C9C2] bg-[#FBEDEA]" : "border-border/70"}`}>
                <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("Outstanding")}</p>
                <p className="mt-1.5 text-[19px] font-semibold">{formatUZS(outstanding)}</p>
                <p className={`mt-1 text-[11.5px] ${overdue ? "text-[#B4483D]" : "text-muted-foreground"}`}>{t("{n} overdue invoices", { n: overdue })}</p>
              </div>
              <div className="rounded-[14px] border border-border/70 p-4">
                <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("New this month")}</p>
                <p className="mt-1.5 text-[19px] font-semibold">{newThisMonth}</p>
                <p className="mt-1 text-[11.5px] text-muted-foreground">{t("students joined")}</p>
              </div>
            </div>
          </Card>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold">{t("Academic summary")}</h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("Read-only. The academic manager and mentors run teaching.")}</p>
            </div>
            <Link href="/academic" className={buttonSecondary}>{t("Academic overview")} <ArrowUpRight className="h-4 w-4" /></Link>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <StatCard label={t("Average band")} value={avgBand} hint={t("across all students")} icon={BarChart3} />
            <StatCard label={t("Homework to mark")} value={awaitingReview.count ?? 0} hint={t("handed in, not yet marked")} icon={ClipboardCheck} />
            <StatCard label={t("Waiting for approval")} value={awaitingApproval.count ?? 0} hint={t("assignments by mentors")} icon={GraduationCap} />
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold">{t("AI this month")}</h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                {aiPlan?.configured ? t("Plan: {name}", { name: aiPlan.plan_name ?? "—" }) : t("No AI marking plan yet: ask Jamy to choose a plan.")}
              </p>
            </div>
            <Link href="/ai-usage" className={buttonSecondary}>{t("AI usage & plan")} <ArrowUpRight className="h-4 w-4" /></Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <StatCard label={t("AI marking spend")} value={`$${Number(aiPlan?.spent_month_usd ?? 0).toFixed(2)}`}
              hint={aiPlan?.budget_usd != null ? t("of ${b} budget", { b: Number(aiPlan.budget_usd).toFixed(2) }) : t("no budget cap")} icon={Cpu} />
            <StatCard label={t("Assessed this month")} value={aiPlan?.used_month ?? 0} hint={aiPlan?.enabled ? t("AI marking on") : t("AI marking off")} icon={Target} />
          </div>
        </Card>
      </div>
    </div>
  );
}
