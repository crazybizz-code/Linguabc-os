import Link from "next/link";
import { ChevronLeft, ChevronRight, Banknote } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, EmptyState, PageHeader, cn, formatUZS } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { addMonths, byGroup, explainGroup, explainLate, explainLine, parseMonth, PAY_KIND_LABEL, STUDENT_COUNT_LABEL, type PayLine, type PayMonth } from "@/lib/payroll";
import { AddAdjustment, ApproveMonth, PayrollSwitch, RemoveAdjustment, SetRule } from "./payroll-forms";

export const metadata = { title: "Payroll" };

/**
 * Teacher payroll (migration 0049). Owner and admins see every teacher and
 * prepare the month; only the owner approves. Everyone else on the staff
 * sees their own pay, draft included. All numbers come from payroll_month.
 */
export default async function PayrollPage({ searchParams }: PageProps<"/payroll">) {
  const { supabase, workspace, t, locale } = await requireAccess("/payroll");
  const L = intlLocale(locale);
  const { month: raw } = await searchParams;
  const { data: centre } = await supabase.from("centers").select("timezone").eq("id", workspace.centerId).single();
  const tz = centre?.timezone ?? "Asia/Tashkent";
  const current = `${new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7)}-01`;
  let month = parseMonth(raw) ?? current;
  if (month > current) month = current;

  const [{ data, error }, staff, groupList] = await Promise.all([
    supabase.rpc("payroll_month", { p_center: workspace.centerId, p_month: month }),
    supabase.from("memberships").select("id, full_name").eq("center_id", workspace.centerId)
      .in("role", ["mentor", "admin", "academic_manager"]).eq("status", "active").order("full_name"),
    supabase.from("groups").select("id, name").eq("center_id", workspace.centerId).eq("status", "active").order("name"),
  ]);
  if (error && /switched off/i.test(error.message)) {
    return <Card><EmptyState icon={Banknote} title={t("Payroll is not used in this centre")} description={t("The owner can switch it on in Payroll.")} /></Card>;
  }
  if (error || !data) return <p className="text-[13px] text-[#B4483D]">{t("Payroll could not be loaded. Try again.")}</p>;
  const pm = data as unknown as PayMonth;
  if (!pm.enabled) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={t("Owner")} title={t("Payroll")} description={t("Work out teacher pay from attendance and payments, and add the salaries to Finance when you approve a month.")} />
        <Card className="max-w-[680px] p-6">
          <h2 className="text-[16px] font-semibold">{t("Payroll is switched off")}</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] text-muted-foreground">
            <li>{t("Each teacher gets their own rule: a fixed salary, a price per lesson, a price per student, or a share of the fees paid in their groups.")}</li>
            <li>{t("A group can have its own rule, for example a share in one group and a price per lesson in another.")}</li>
            <li>{t("Admins can prepare the month; only you approve it. Teachers see their own pay.")}</li>
          </ul>
          <p className="mt-3 text-[12.5px] text-muted-foreground">{t("If your centre pays teachers outside Jamy, leave it off. Nobody but you sees it while it is off.")}</p>
          <div className="mt-5"><PayrollSwitch on={false} /></div>
        </Card>
      </div>
    );
  }
  const monthLabel = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString(L, { month: "long", year: "numeric", timeZone: "UTC" });
  const dayLabel = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString(L, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const q = (m: string) => `/payroll?month=${m.slice(0, 7)}`;
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const status = pm.approved
    ? <Badge tone="green">{t("Approved")}</Badge>
    : <Badge tone="amber">{t("Draft: changes as attendance and payments come in")}</Badge>;

  const nav = (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={q(prev)} aria-label={t("Previous month")} className="grid h-9 w-9 place-items-center rounded-full border border-border/80 hover:bg-white"><ChevronLeft className="h-4 w-4" /></Link>
      <span className="min-w-[150px] text-center text-[14px] font-semibold capitalize">{monthLabel(month)}</span>
      {next <= current
        ? <Link href={q(next)} aria-label={t("Next month")} className="grid h-9 w-9 place-items-center rounded-full border border-border/80 hover:bg-white"><ChevronRight className="h-4 w-4" /></Link>
        : <span className="h-9 w-9" />}
      {status}
      {pm.approved && pm.approved_by && <span className="text-[12px] text-muted-foreground">{t("by {name}", { name: pm.approved_by })}</span>}
    </div>
  );

  // A teacher (or anyone without the payroll role) sees their own pay only.
  if (!pm.can_manage) {
    const line = pm.lines[0];
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={t("My pay")} title={t("My pay")} description={t("What you earn this month and how it is worked out.")} />
        {nav}
        {!line ? (
          <Card><EmptyState icon={Banknote} title={t("No pay for this month")} description={t("Ask the owner to set your pay rule.")} /></Card>
        ) : (
          <Card className="p-5">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{pm.approved ? t("Approved pay") : t("Pay so far")}</p>
            <p className="mt-2 text-[30px] font-semibold tracking-[-0.03em]">{formatUZS(line.amount)}</p>
            <Breakdown line={line} t={t} day={dayLabel} month={monthLabel} removable={false} approved={pm.approved} />
            {!pm.approved && <p className="mt-4 text-[12px] text-muted-foreground">{t("This is a draft. It grows as lessons are marked and payments come in, and is final once the owner approves it.")}</p>}
          </Card>
        )}
      </div>
    );
  }

  const early = month === current;
  const firstOpen = pm.approved ? next : month;
  const listed = new Set(pm.lines.map((l) => l.member_id));
  const unlisted = (staff.data ?? []).filter((m) => !listed.has(m.id));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={workspace.role === "owner" ? t("Owner") : t("Admin")} title={t("Payroll")}
        description={t("Teacher pay for the month, worked out from attendance and payments. Approving locks the month and adds the salaries to Finance.")}
        actions={!pm.approved && pm.can_approve && pm.lines.length > 0 && !early
          ? <ApproveMonth month={month} monthLabel={monthLabel(month)} total={formatUZS(pm.total)} count={pm.lines.length} early={false} />
          : undefined} />
      {!pm.approved && pm.can_approve && early && <p className="-mt-3 text-[12px] text-muted-foreground">{t("You can approve this month once it has ended.")}</p>}
      {nav}

      <Card className="grid divide-border/60 sm:grid-cols-3 sm:divide-x">
        <Figure label={t("Total pay")} value={formatUZS(pm.total)} />
        <Figure label={t("Teachers and staff")} value={String(pm.lines.length)} />
        <Figure label={t("Without a pay rule")} value={String(pm.lines.filter((l) => !l.rule).length)}
          tone={pm.lines.some((l) => !l.rule) ? "bad" : undefined} />
      </Card>
      {!pm.approved && unlisted.length > 0 && (
        <div className="-mt-2 flex flex-wrap items-center gap-3 text-[12.5px] text-muted-foreground">
          <span>{t("Admins and other staff appear here once they have a pay rule.")}</span>
          <SetRule rule={null} firstMonth={firstOpen} members={unlisted} groups={groupList.data ?? []} />
        </div>
      )}
      {!pm.approved && !pm.can_approve && <p className="-mt-3 text-[12px] text-muted-foreground">{t("You can set rules and add bonuses or deductions. The owner approves the month.")}</p>}

      {pm.lines.length === 0 ? (
        <Card><EmptyState icon={Banknote} title={t("No teachers to pay")} description={t("Invite mentors in Staff, then set each one's pay rule here.")} /></Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border/50">
            {pm.lines.map((line) => (
              <li key={line.member_id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-[240px] flex-1">
                  <p className="text-[13.5px] font-semibold">{line.full_name}</p>
                  {line.rule
                    ? <p className="text-[12px] text-muted-foreground">{t(PAY_KIND_LABEL[line.rule.kind])}
                        {line.rule.kind === "per_student" && line.rule.student_count && ` · ${t(STUDENT_COUNT_LABEL[line.rule.student_count])}`}
                        {` · ${t("since {month}", { month: monthLabel(line.rule.starts_on) })}`}</p>
                    : <p className="text-[12px] font-medium text-[#B4483D]">{t("No pay rule")}</p>}
                  <Breakdown line={line} t={t} day={dayLabel} month={monthLabel} removable={!pm.approved} approved={pm.approved} />
                </div>
                <div className="flex flex-col items-end gap-2">
                  <span className={cn("text-[16px] font-semibold", line.amount < 0 && "text-[#B4483D]")}>{formatUZS(line.amount)}</span>
                  {!pm.approved && (
                    <div className="flex flex-wrap justify-end gap-2">
                      <SetRule memberId={line.member_id} name={line.full_name} rule={line.rule} firstMonth={firstOpen} groups={groupList.data ?? []} />
                      <AddAdjustment memberId={line.member_id} name={line.full_name} month={month} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {pm.can_approve && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-4 text-[12px] text-muted-foreground">
          <span>{t("Not using payroll? Switching it off hides it from admins and teachers. Nothing is deleted.")}</span>
          <PayrollSwitch on />
        </div>
      )}
    </div>
  );
}

type TFn = (key: string, vars?: Record<string, string | number>) => string;

function Breakdown({ line, t, day, month, removable, approved }: { line: PayLine; t: TFn; day: (s: string) => string; month: (s: string) => string; removable: boolean; approved: boolean }) {
  const general = line.rule && line.rule.kind !== "none" && line.rule.base > 0 ? line.rule.base : 0;
  return (
    <dl className="mt-3 space-y-1.5 text-[12.5px]">
      {byGroup(line) ? (
        <>
          {general > 0 && <div className="flex justify-between gap-6"><dt className="text-muted-foreground">{line.rule?.kind === "fixed" ? t("Fixed monthly") : t("Fixed base")}</dt><dd className="whitespace-nowrap font-medium">{formatUZS(general)}</dd></div>}
          {line.groups.map((g) => (
            <div key={g.group_id} className="flex justify-between gap-6">
              <dt className="text-muted-foreground"><span className="font-medium text-[#17211D]">{g.group_name}</span>
                {g.own_rule && <span className="ml-1.5 rounded-full bg-[#E4ECF1] px-1.5 py-px text-[10.5px] text-[#3E6378]">{t("own rule")}</span>}
                {" · "}{explainGroup(g, t)}</dt>
              <dd className="whitespace-nowrap font-medium">{formatUZS(g.amount)}</dd>
            </div>
          ))}
        </>
      ) : (
        <div className="flex justify-between gap-6"><dt className="text-muted-foreground">{explainLine(line, t)}</dt><dd className="whitespace-nowrap font-medium">{formatUZS(line.rule_amount)}</dd></div>
      )}
      {line.adjustment_list.map((a) => ({ a, late: explainLate(a, t, day, month) })).map(({ a, late }) => (
        <div key={a.id} className="flex justify-between gap-6">
          <dt className="text-muted-foreground">
            {late ? <><span className="font-medium text-[#17211D]">{late.title}</span><span className="block text-[11.5px]">{late.why}</span></>
              : <>{a.amount > 0 ? t("Bonus") : t("Deduction")}: {a.reason}</>}
            {removable && !late && <> · <RemoveAdjustment id={a.id} label={`${line.full_name}: ${formatUZS(a.amount)} · ${a.reason}`} /></>}
          </dt>
          <dd className={cn("whitespace-nowrap font-medium", a.amount < 0 && "text-[#B4483D]")}>{a.amount > 0 ? "+" : ""}{formatUZS(a.amount)}</dd>
        </div>
      ))}
      {approved && line.adjustment_list.length === 0 && line.adjustments !== 0 && (
        <div className="flex justify-between gap-6"><dt className="text-muted-foreground">{t("Bonuses and deductions")}</dt><dd className="font-medium">{formatUZS(line.adjustments)}</dd></div>
      )}
    </dl>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="p-5">
      <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{label}</p>
      <p className={cn("mt-2 text-[24px] font-semibold tracking-[-0.03em]", tone === "bad" && "text-[#B4483D]")}>{value}</p>
    </div>
  );
}
