import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth/current";
import { localDateISO, monthStartISO } from "@/lib/dates";
import { fetchAllPages, inChunks } from "@/lib/supabase/paging";
import { Card, PageHeader, buttonSecondary, cn } from "@/components/ui/primitives";
import { PaymentsTable, type InvoiceRow } from "./payments-table";
import type { RefundablePayment } from "./refund-payment";
import { RunBilling } from "./run-billing";
import { AutoBilling } from "./auto-billing";
import { PackageRules } from "./package-rules";
import { invoiceLabel } from "@/lib/billing";
import { intlLocale } from "@/i18n";

export const metadata = { title: "Payments" };

const shift = (period: string, n: number) => {
  const d = new Date(`${period}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const { supabase, workspace, isAdmin, t, locale } = await getStaffContext();
  const label = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" });
  const monthOnly = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString(intlLocale(locale), { month: "long", timeZone: "UTC" });
  if (!isAdmin) redirect("/dashboard");
  const { month } = await searchParams;
  const current = monthStartISO();
  const period = typeof month === "string" && /^\d{4}-\d{2}-01$/.test(month) ? month : current;
  const center = workspace.centerId;

  const nextMonth = shift(period, 1);
  const centerRow = await supabase.from("centers").select("auto_billing, package_counting, package_notice").eq("id", center).maybeSingle();

  // Every query is paged or chunked: PostgREST stops at 1,000 rows, and a centre's
  // payment history passes that within a few months.
  const [inv, monthPayments] = await Promise.all([
    fetchAllPages((from, to) => supabase.from("invoice_balances").select("*")
      .eq("center_id", center).eq("period", period).order("id").range(from, to)),
    // Money in during this month in Tashkent time (CENTER_TZ, UTC+5 all year),
    // whatever invoice it was for. A payment at 02:00 on the 1st is this month's.
    fetchAllPages((from, to) => supabase.from("payments").select("kind, amount")
      .eq("center_id", center).gte("paid_at", `${period}T00:00:00+05:00`).lt("paid_at", `${nextMonth}T00:00:00+05:00`)
      .order("id").range(from, to)),
  ]);
  const invoiceIds = inv.map((i) => i.id!);
  const studentIds = inv.map((i) => i.student_id!);
  const [students, enrollments, groups, guardians, payments, reminded] = await Promise.all([
    inChunks(studentIds, (ids) => supabase.from("students").select("id, full_name").in("id", ids)),
    inChunks(inv.map((i) => i.enrollment_id!).filter(Boolean), (ids) => supabase.from("enrollments").select("id, group_id").in("id", ids)),
    fetchAllPages((from, to) => supabase.from("groups").select("id, name").eq("center_id", center).order("id").range(from, to)),
    inChunks(studentIds, (ids) => supabase.from("guardians").select("student_id, full_name, is_primary").in("student_id", ids)),
    // Payments on this month's invoices. An invoice rarely has more than a few
    // payments, so 50 invoices per chunk stays well under 1,000 rows.
    inChunks(invoiceIds, (ids) => supabase.from("payments").select("id, invoice_id, kind, amount, paid_at, receipt_no, refund_of")
      .in("invoice_id", ids), 50),
    inChunks(invoiceIds, (ids) => supabase.from("invoices").select("id, last_reminded_at, void_reason").in("id", ids)),
  ]);
  const remindedAt = new Map(reminded.map((i) => [i.id, i.last_reminded_at]));
  const studentName = new Map(students.map((s) => [s.id, s.full_name]));
  const enrollGroup = new Map(enrollments.map((e) => [e.id, e.group_id]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const parent = new Map<string, string>();
  guardians.sort((a, b) => Number(b.is_primary) - Number(a.is_primary)).forEach((g) => !parent.has(g.student_id) && parent.set(g.student_id, g.full_name));
  // Chunks come back one after another, so sort again before taking the newest payment.
  payments.sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  const voidReason = new Map(reminded.map((i) => [i.id, i.void_reason]));
  // What is still refundable on each payment, grouped by invoice (newest payment first).
  // Refunds carry the original payment's invoice_id, so they are in this list too.
  const refunded = new Map<string, number>();
  payments.forEach((p) => p.kind === "refund" && p.refund_of && refunded.set(p.refund_of, (refunded.get(p.refund_of) ?? 0) + Number(p.amount)));
  const refundable = new Map<string, RefundablePayment[]>();
  payments.forEach((p) => {
    if (p.kind !== "payment" || !p.invoice_id) return;
    const left = Number(p.amount) - (refunded.get(p.id) ?? 0);
    if (left <= 0) return;
    const list = refundable.get(p.invoice_id) ?? [];
    list.push({ id: p.id, receiptNo: p.receipt_no, date: localDateISO(p.paid_at), refundable: left });
    refundable.set(p.invoice_id, list);
  });
  const lastPay = new Map<string, { id: string; date: string }>();
  payments.forEach((p) => p.kind === "payment" && p.invoice_id && !lastPay.has(p.invoice_id) && lastPay.set(p.invoice_id, { id: p.id, date: localDateISO(p.paid_at) }));

  const rows: InvoiceRow[] = inv
    .map((i) => ({
      id: i.id!,
      studentId: i.student_id!,
      student: studentName.get(i.student_id!) ?? "—",
      group: groupName.get(enrollGroup.get(i.enrollment_id!) ?? "") ?? "—",
      plan: i.kind && i.kind !== "monthly" ? invoiceLabel(i, t, intlLocale(locale)) : null,
      amount: Number(i.amount),
      balance: Number(i.balance),
      dueDate: i.due_date!,
      status: i.payment_status as InvoiceRow["status"],
      lastPayment: lastPay.get(i.id!)?.date ?? null,
      lastPaymentId: lastPay.get(i.id!)?.id ?? null,
      parent: parent.get(i.student_id!) ?? "—",
      remindedAt: remindedAt.get(i.id!) ?? null,
      voidReason: voidReason.get(i.id!) ?? null,
      refundable: refundable.get(i.id!) ?? [],
    }))
    .sort((a, b) => a.student.localeCompare(b.student));

  const collected = monthPayments.reduce((a, p) => a + (p.kind === "payment" ? Number(p.amount) : -Number(p.amount)), 0);
  const sumBy = (s: string[]) => rows.filter((r) => s.includes(r.status)).reduce((a, r) => a + r.balance, 0);
  const countBy = (s: string[]) => rows.filter((r) => s.includes(r.status)).length;

  const kpis = [
    { label: t("Collected this month"), value: short(collected), hint: t("{n} payments", { n: monthPayments.filter((p) => p.kind === "payment").length }), red: false },
    { label: t("Pending"), value: short(sumBy(["pending"])), hint: t("{n} students", { n: countBy(["pending"]) }), red: false },
    { label: t("Overdue"), value: short(sumBy(["overdue"])), hint: t("{n} students", { n: countBy(["overdue"]) }), red: countBy(["overdue"]) > 0 },
    { label: t("Partial"), value: short(sumBy(["partial"])), hint: t("{n} partly paid", { n: countBy(["partial"]) }), red: false },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("Administrative operations")}
        title={t("Payments")}
        description={t("Student tuition — who has paid, who hasn't, and what to do about it. Families get an in-app reminder 3 days before a fee is due and weekly while it is overdue.")}
        actions={<div className="flex flex-wrap items-center justify-end gap-3"><AutoBilling on={centerRow.data?.auto_billing ?? false} canChange={workspace.role === "owner"} /><PackageRules counting={centerRow.data?.package_counting ?? "held_except_excused"} notice={centerRow.data?.package_notice ?? 2} /><Link href="/payments/debtors" className={buttonSecondary}>{t("Debtors")}</Link><RunBilling period={period} label={monthOnly(period)} /></div>}
      />
      <Card className="grid grid-cols-2 divide-border/60 xl:grid-cols-4 xl:divide-x">
        {kpis.map((k) => (
          <div key={k.label} className="p-5">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{k.label}</p>
            <p className={cn("mt-2 text-[24px] font-semibold tracking-[-0.03em]", k.red && "text-[#B4483D]")}>
              {k.value} <span className="text-[11px] font-medium text-muted-foreground">UZS</span>
            </p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">{k.hint}</p>
          </div>
        ))}
      </Card>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border/60 px-4 pt-4 pb-3 text-[12.5px]">
          <Link href={`/payments?month=${shift(period, -1)}`} className="rounded-[8px] border border-border/80 px-2.5 py-1 hover:bg-white">←</Link>
          <span className="min-w-[120px] text-center font-medium">{label(period)}</span>
          <Link href={`/payments?month=${nextMonth}`} className="rounded-[8px] border border-border/80 px-2.5 py-1 hover:bg-white">→</Link>
          {period !== current && <Link href="/payments" className="ml-2 text-[#12392B] hover:underline">{t("This month")}</Link>}
        </div>
        <PaymentsTable rows={rows} periodLabel={label(period)} isOwner={workspace.role === "owner"} />
      </Card>
    </div>
  );
}
