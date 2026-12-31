import Link from "next/link";
import { requireAccess } from "@/lib/auth/current";
import { Card, PageHeader, cn, formatUZS } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { LEAVE_REASON_LABEL } from "@/lib/leaving";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Reports" };

type Report = {
  money: { collected: number; payments: number; refunds: number; by_method: Record<string, number> };
  invoices: { invoiced: number; outstanding: number; overdue: number; overdue_students: number };
  attendance: { present: number; absent: number; excused: number; rate: number | null };
  lessons: { held: number; cancelled: number };
  students: { active: number; joined: number; left: number };
  capacity: { seats: number; filled: number; groups: number };
  academic: { homework_set: number; submitted: number; average_score: number | null; mocks: number; average_band: number | null };
  months: { month: string; collected: number; invoiced: number }[];
};

type RetRow = { group?: string; mentor?: string | null; at_start: number; left_of_start: number; joined: number; left: number };
type EconRow = { group_id: string; group: string; mentor: string | null; invoiced: number; credited: number; paid: number; owed: number;
  teacher_pay: number; margin: number; students: number; left: number; attendance: number | null; band: number | null; ml_score: number | null };
type Economics = { estimated_months: string[]; payroll_used: boolean; groups: EconRow[]; unassigned_pay: number;
  totals: { invoiced: number; credited: number; paid: number; owed: number; teacher_pay: number; margin: number } };
type Retention = { groups: RetRow[]; teachers: RetRow[]; reasons: Record<string, number>; at_start: number; left_of_start: number; joined: number; left: number };

const PERIODS = { month: "This month", last: "Last month", quarter: "Last 3 months", year: "Last 12 months" } as const;
const iso = (d: Date) => d.toISOString().slice(0, 10);
function range(p: keyof typeof PERIODS) {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tashkent" }));
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "last") return [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))];
  if (p === "quarter") return [iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m, now.getDate())))];
  if (p === "year") return [iso(new Date(Date.UTC(y, m - 11, 1))), iso(new Date(Date.UTC(y, m, now.getDate())))];
  return [iso(new Date(Date.UTC(y, m, 1))), iso(new Date(Date.UTC(y, m, now.getDate())))];
}

/** The centre in numbers: collections, attendance, capacity and academic output over one period. Owner and admin. */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const { supabase, workspace, t, locale } = await requireAccess("/reports");
  const L = intlLocale(locale);
  const { period: raw } = await searchParams;
  const period = (typeof raw === "string" && raw in PERIODS ? raw : "month") as keyof typeof PERIODS;
  const [from, to] = range(period);
  const [{ data, error }, { data: ret }, { data: econ }] = await Promise.all([
    supabase.rpc("center_report", { p_center: workspace.centerId, p_from: from, p_to: to }),
    supabase.rpc("retention_report", { p_center: workspace.centerId, p_from: from, p_to: to }),
    supabase.rpc("group_economics", { p_center: workspace.centerId, p_from: from, p_to: to }),
  ]);
  if (error || !data) return <p className="text-[13px] text-[#B4483D]">{t("The report could not be loaded. Try again.")}</p>;
  const r = data as unknown as Report;
  const max = Math.max(1, ...r.months.map((m) => Math.max(m.collected, m.invoiced)));
  const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * a) / b) : null);
  const collectionRate = pct(r.invoices.invoiced - r.invoices.outstanding, r.invoices.invoiced);

  const rt = ret as unknown as Retention | null;
  const ec = econ as unknown as Economics | null;
  const num = (n: number) => Number(n).toLocaleString("en-US");
  // "October, November, December 2026": months grouped under their year
  const monthList = (ms: string[]) => Object.entries(Object.groupBy(ms, (m) => m.slice(0, 4)))
    .map(([y, list]) => `${(list ?? []).map((m) => new Date(`${m}T00:00:00Z`).toLocaleDateString(L, { month: "long", timeZone: "UTC" })).join(", ")} ${y}`)
    .join("; ");
  const kept = (a: number, l: number) => (a > 0 ? `${Math.round((100 * (a - l)) / a)}%` : "—");

  const tiles: [string, string, string?, boolean?][] = [
    [t("Collected"), formatUZS(r.money.collected), t("{n} payments", { n: r.money.payments })],
    [t("Collection rate"), collectionRate == null ? "—" : `${collectionRate}%`, t("of what was invoiced")],
    [t("Overdue"), formatUZS(r.invoices.overdue), t("{n} students", { n: r.invoices.overdue_students }), r.invoices.overdue > 0],
    [t("Attendance"), r.attendance.rate == null ? "—" : `${r.attendance.rate}%`, t("{n} lessons held", { n: r.lessons.held })],
    [t("Seats filled"), r.capacity.seats ? `${pct(r.capacity.filled, r.capacity.seats)}%` : String(r.capacity.filled), `${r.capacity.filled} / ${r.capacity.seats || "—"}`],
    [t("Active students"), String(r.students.active), t("+{a} joined · {b} left", { a: r.students.joined, b: r.students.left })],
    [t("Homework"), String(r.academic.homework_set), t("{n} submissions · average {s}", { n: r.academic.submitted, s: r.academic.average_score == null ? "—" : `${r.academic.average_score}%` })],
    [t("Mocks"), String(r.academic.mocks), t("average practice band {b}", { b: r.academic.average_band == null ? "—" : Number(r.academic.average_band).toFixed(1) })],
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Owner reporting")} title={t("Reports")}
        description={t("The centre in numbers — collections, attendance, capacity and academic output over one period.")} />
      <div className="flex flex-wrap gap-2">
        {(Object.keys(PERIODS) as (keyof typeof PERIODS)[]).map((p) => (
          <Link key={p} href={`/reports?period=${p}`}
            className={cn("rounded-full border px-3.5 py-1.5 text-[12.5px]", p === period ? "border-[#12392B] bg-[#12392B] text-[#FAF5EF]" : "border-border/80 bg-[#FCF8F4] hover:bg-white")}>
            {t(PERIODS[p])}
          </Link>
        ))}
        <span className="ml-auto self-center text-[12px] text-muted-foreground">{new Date(`${from}T12:00:00Z`).toLocaleDateString(L, { day: "numeric", month: "short", year: "numeric" })} – {new Date(`${to}T12:00:00Z`).toLocaleDateString(L, { day: "numeric", month: "short", year: "numeric" })}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([k, v, hint, red]) => (
          <Card key={k} className="p-5">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{k}</p>
            <p className={cn("mt-2 text-[22px] font-semibold tracking-[-0.03em]", red && "text-[#B4483D]")}>{v}</p>
            {hint && <p className="mt-1 text-[11.5px] text-muted-foreground">{hint}</p>}
          </Card>
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Collections, last 6 months")}</h2>
          <p className="text-[12px] text-muted-foreground">{t("Collected against invoiced, UZS")}</p>
          <div className="mt-5 flex h-48 items-end gap-3">
            {r.months.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-1.5">
                <div className="flex h-40 w-full items-end justify-center gap-1">
                  <div className="w-1/3 rounded-t-[4px] bg-[#E8DCCB]" style={{ height: `${(m.invoiced / max) * 100}%` }} title={`${t("Invoiced")}: ${formatUZS(m.invoiced)}`} />
                  <div className="w-1/3 rounded-t-[4px] bg-[#12392B]" style={{ height: `${(m.collected / max) * 100}%` }} title={`${t("Collected")}: ${formatUZS(m.collected)}`} />
                </div>
                <span className="text-[11px] text-muted-foreground">{new Date(m.month).toLocaleDateString(L, { month: "short", timeZone: "UTC" })}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-4 text-[11.5px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#E8DCCB]" />{t("Invoiced")}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#12392B]" />{t("Collected")}</span>
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("By payment method")}</h2>
          {Object.keys(r.money.by_method).length === 0 ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t("No payments in this period.")}</p> : (
            <ul className="mt-3 space-y-2.5">
              {Object.entries(r.money.by_method).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <li key={k}>
                  <div className="flex justify-between text-[12.5px]"><span>{t(k === "bank_transfer" ? "Bank transfer" : k[0].toUpperCase() + k.slice(1))}</span><span className="font-medium">{formatUZS(v)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#F5ECE8]"><div className="h-full rounded-full bg-[#12392B]" style={{ width: `${pct(v, r.money.collected + r.money.refunds) ?? 0}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 border-t border-border/60 pt-4 text-[12.5px]">
            <div className="flex justify-between"><span className="text-muted-foreground">{t("Invoiced")}</span><span>{formatUZS(r.invoices.invoiced)}</span></div>
            <div className="mt-1 flex justify-between"><span className="text-muted-foreground">{t("Outstanding")}</span><span>{formatUZS(r.invoices.outstanding)}</span></div>
            <div className="mt-1 flex justify-between"><span className="text-muted-foreground">{t("Refunds")}</span><span>{formatUZS(r.money.refunds)}</span></div>
            <div className="mt-1 flex justify-between"><span className="text-muted-foreground">{t("Lessons cancelled")}</span><span>{r.lessons.cancelled}</span></div>
          </div>
        </Card>
            </div>
      {ec && (
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Groups: money and results")} <span className="text-[12px] font-normal text-muted-foreground">· UZS</span></h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {t("Margin is what was invoiced, minus credits and teacher pay. Rent and other costs are not split over groups.")}
          </p>
          {ec.groups.length === 0 ? <p className="mt-3 text-[12.5px] text-muted-foreground">{t("No groups with students or invoices in this period.")}</p> : (
            <div className="mt-4 overflow-x-auto">
              <CardTable className="w-full min-w-[820px] text-left text-[12.5px]">
                <thead className="text-[11px] uppercase tracking-[0.06em] text-[#5F6B66]">
                  <tr>{[t("Group"), t("Students"), t("Left"), t("Attendance"), t("Results"), t("Invoiced"), t("Collected"), t("Teacher pay"), t("Margin")]
                    .map((h, i) => <th key={h} className={cn("py-1.5 pr-3 font-medium", i >= 5 && "text-right")}>{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {ec.groups.map((g) => (
                    <tr key={g.group_id}>
                      <td className="py-2 pr-3"><Link href={`/groups/${g.group_id}`} className="font-medium hover:underline">{g.group}</Link>
                        {g.mentor && <span className="ml-1.5 text-muted-foreground">{g.mentor}</span>}</td>
                      <td className="py-2 pr-3 tabular-nums">{g.students}</td>
                      <td className={cn("py-2 pr-3 tabular-nums", g.left > 0 && "text-[#B4483D]")}>{g.left}</td>
                      <td className="py-2 pr-3 tabular-nums">{g.attendance == null ? "—" : `${g.attendance}%`}</td>
                      <td className="py-2 pr-3 tabular-nums">{[g.band != null ? t("practice band {b}", { b: Number(g.band).toFixed(1) }) : null, g.ml_score != null ? t("Multilevel {s}", { s: g.ml_score }) : null].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{num(g.invoiced - g.credited)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{num(g.paid)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{ec.payroll_used ? num(g.teacher_pay) : "—"}</td>
                      <td className={cn("py-2 pr-3 text-right font-medium tabular-nums whitespace-nowrap", g.margin < 0 && "text-[#B4483D]")}>{ec.payroll_used ? num(g.margin) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border font-medium">
                  <tr>
                    <td className="py-2 pr-3" colSpan={5}>{t("All groups")}</td>
                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{num(ec.totals.invoiced - ec.totals.credited)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{num(ec.totals.paid)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{ec.payroll_used ? num(ec.totals.teacher_pay) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{ec.payroll_used ? num(ec.totals.margin) : "—"}</td>
                  </tr>
                </tfoot>
              </CardTable>
            </div>
          )}
          <div className="mt-3 space-y-1 text-[12px] text-muted-foreground">
            {!ec.payroll_used && <p>{t("Teacher pay shows once pay rules are set in Payroll.")}</p>}
            {ec.payroll_used && ec.estimated_months.length > 0 && (
              <p>{t("Payroll for {months} is not approved yet, so teacher pay there is an estimate.", { months: monthList(ec.estimated_months) })}</p>
            )}
            {ec.payroll_used && ec.unassigned_pay > 0 && (
              <p>{t("{sum} of pay is not tied to a group (staff salaries, teachers without lessons).", { sum: formatUZS(ec.unassigned_pay) })}</p>
            )}
          </div>
        </Card>
      )}
      {rt && (
        <Card className="p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold">{t("Retention")}</h2>
            <p className="text-[12.5px] text-muted-foreground">
              {t("Kept {pct} of the {n} students enrolled on the first day · {j} joined · {l} left", { pct: kept(rt.at_start, rt.left_of_start), n: rt.at_start, j: rt.joined, l: rt.left })}
            </p>
          </div>
          {rt.groups.length === 0 ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t("No enrolments in this period.")}</p> : (
            <div className="mt-4 grid gap-6 lg:grid-cols-[2fr_1fr]">
              <div className="space-y-5 overflow-x-auto">
                {([["groups", t("Group")], ["teachers", t("Teacher")]] as const).map(([k, head]) => (
                  <CardTable key={k} className="w-full min-w-[480px] text-left text-[12.5px]">
                    <thead className="text-[11px] uppercase tracking-[0.06em] text-[#5F6B66]">
                      <tr>{[head, t("On the first day"), t("Left"), t("Kept"), t("Joined")].map((h) => <th key={h} className="py-1.5 pr-3 font-medium">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {rt[k].map((g, i) => (
                        <tr key={i}>
                          <td className="py-2 pr-3">{k === "groups" ? <>{g.group}<span className="ml-1.5 text-muted-foreground">{g.mentor ?? ""}</span></> : g.mentor}</td>
                          <td className="py-2 pr-3 tabular-nums">{g.at_start}</td>
                          <td className={cn("py-2 pr-3 tabular-nums", g.left > 0 && "text-[#B4483D]")}>{g.left}</td>
                          <td className="py-2 pr-3 font-medium tabular-nums">{kept(g.at_start, g.left_of_start)}</td>
                          <td className="py-2 pr-3 tabular-nums">{g.joined}</td>
                        </tr>
                      ))}
                    </tbody>
                  </CardTable>
                ))}
              </div>
              <div>
                <h3 className="text-[13px] font-semibold">{t("Why students left")}</h3>
                {Object.keys(rt.reasons).length === 0 ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t("Nobody left in this period.")}</p> : (
                  <ul className="mt-3 space-y-2.5">
                    {Object.entries(rt.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                      <li key={k}>
                        <div className="flex justify-between text-[12.5px]"><span>{t(LEAVE_REASON_LABEL[k] ?? k)}</span><span className="font-medium">{v}</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#F5ECE8]"><div className="h-full rounded-full bg-[#B4483D]" style={{ width: `${pct(v, rt.left) ?? 0}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
