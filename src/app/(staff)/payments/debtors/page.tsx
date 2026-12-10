import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffContext } from "@/lib/auth/current";
import { localDateISO, todayISO } from "@/lib/dates";
import { Card, PageHeader, buttonSecondary } from "@/components/ui/primitives";
import { DebtorsTable, type DebtorRow } from "./debtors-table";
import { invoiceLabel } from "@/lib/billing";
import { intlLocale } from "@/i18n";

export const metadata = { title: "Debtors" };

const PAGE = 1000; // PostgREST returns at most 1,000 rows per request

/** Every student who owes money on an invoice that is past its due date, across all months. */
export default async function DebtorsPage() {
  const { supabase, workspace, isAdmin, t, locale } = await getStaffContext();
  if (!isAdmin) redirect("/dashboard");
  const center = workspace.centerId;
  const today = todayISO();

  // A failed query must show an error, never "nobody owes money".
  const ok = <R,>(r: { data: R[] | null; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  };

  // Unpaid, not void, already due. Paged so a big centre is not cut off at 1,000 invoices.
  type Inv = { id: string | null; student_id: string | null; enrollment_id: string | null; period: string | null; due_date: string | null; amount: number | null; balance: number | null; kind: "monthly" | "package" | "course" | null; seq: number | null; of_n: number | null; lessons: number | null };
  const invoices: Inv[] = [];
  for (let from = 0; ; from += PAGE) {
    const data = ok(await supabase.from("invoice_balances")
      .select("id, student_id, enrollment_id, period, due_date, amount, balance, kind, seq, of_n, lessons")
      .eq("center_id", center).neq("payment_status", "void").gt("balance", 0).lt("due_date", today)
      .order("due_date").order("id").range(from, from + PAGE - 1));
    invoices.push(...data);
    if (data.length < PAGE) break;
  }
  const studentIds = [...new Set(invoices.map((i) => i.student_id!))];

  // Look-ups go in chunks: a long list of ids in one URL can pass the gateway's limit.
  const chunks = <T,>(ids: string[], n = 150) => Array.from({ length: Math.ceil(ids.length / n) }, (_, k) => ids.slice(k * n, k * n + n)) as T[];
  const each = async <R,>(ids: string[], q: (part: string[]) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>, n = 150) =>
    (await Promise.all(chunks<string[]>(ids, n).map(q))).flatMap(ok);
  const [students, enrollments, groups, guardians, payments, reminded] = await Promise.all([
    each(studentIds, (ids) => supabase.from("students").select("id, full_name, phone").in("id", ids)),
    each(studentIds, (ids) => supabase.from("enrollments").select("id, group_id").in("student_id", ids)),
    supabase.from("groups").select("id, name").eq("center_id", center).then(ok),
    each(studentIds, (ids) => supabase.from("guardians").select("student_id, full_name, phone, is_primary").in("student_id", ids)),
    // Last payment per student, newest first. Small chunks so 1,000 rows cover about 50 payments per student.
    each(studentIds, (ids) => supabase.from("payments").select("student_id, paid_at").eq("kind", "payment").in("student_id", ids).order("paid_at", { ascending: false }).limit(PAGE), 20),
    each(invoices.map((i) => i.id!), (ids) => supabase.from("invoices").select("id, last_reminded_at").in("id", ids)),
  ]);
  const student = new Map(students.map((s) => [s.id, s]));
  const enrollGroup = new Map(enrollments.map((e) => [e.id, e.group_id]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const parent = new Map<string, { name: string; phone: string | null }>();
  guardians.sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .forEach((g) => !parent.has(g.student_id) && parent.set(g.student_id, { name: g.full_name, phone: g.phone }));
  const lastPay = new Map<string, string>();
  payments.forEach((p) => !lastPay.has(p.student_id) && lastPay.set(p.student_id, localDateISO(p.paid_at)));
  const remindedAt = new Map(reminded.map((i) => [i.id, i.last_reminded_at]));

  const days = (d: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86400000);
  const byStudent = new Map<string, DebtorRow>();
  for (const i of invoices) {
    const sid = i.student_id!;
    const group = groupName.get(enrollGroup.get(i.enrollment_id!) ?? "") ?? "—";
    let row = byStudent.get(sid);
    if (!row) {
      const s = student.get(sid);
      const p = parent.get(sid);
      row = {
        studentId: sid, student: s?.full_name ?? "—", phone: s?.phone ?? null,
        parent: p?.name ?? null, parentPhone: p?.phone ?? null,
        groups: [], total: 0, daysOverdue: days(i.due_date!), lastPayment: lastPay.get(sid) ?? null, invoices: [],
      };
      byStudent.set(sid, row);
    }
    if (!row.groups.includes(group)) row.groups.push(group);
    row.total += Number(i.balance);
    row.invoices.push({ id: i.id!, period: i.period!, label: i.kind && i.kind !== "monthly" ? invoiceLabel(i, t, intlLocale(locale)) : i.period!.slice(0, 7), group, dueDate: i.due_date!, amount: Number(i.amount), balance: Number(i.balance), days: days(i.due_date!), remindedAt: remindedAt.get(i.id!) ?? null });
  }
  // Oldest debt first: that is who the admin should call first.
  const rows = [...byStudent.values()].sort((a, b) => b.daysOverdue - a.daysOverdue || b.total - a.total);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("Administrative operations")}
        title={t("Debtors")}
        description={t("Everyone with an unpaid fee past its due date, across all months. Oldest debt first.")}
        actions={<Link href="/payments" className={buttonSecondary}>{t("Payments")}</Link>}
      />
      <Card className="overflow-hidden">
        <DebtorsTable rows={rows} today={today} />
      </Card>
    </div>
  );
}
