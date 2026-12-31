"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Wallet } from "lucide-react";
import { Avatar, Badge, EmptyState, formatUZS, type Tone } from "@/components/ui/primitives";
import { RecordPayment } from "./record-payment";
import { RemindButton } from "./remind-button";
import { RefundPayment, type RefundablePayment } from "./refund-payment";
import { VoidInvoice } from "./void-invoice";
import { useT } from "@/i18n/client";
import { CardTable } from "@/components/ui/card-table";

export type InvoiceRow = {
  id: string;
  studentId: string;
  student: string;
  group: string;
  /** "Package 2 · 8 lessons" etc.; null for a monthly invoice */
  plan: string | null;
  amount: number;
  balance: number;
  dueDate: string;
  status: "paid" | "partial" | "pending" | "overdue" | "void";
  lastPayment: string | null;
  lastPaymentId: string | null;
  parent: string;
  remindedAt: string | null;
  voidReason: string | null;
  refundable: RefundablePayment[];
};

const TONE: Record<string, Tone> = { paid: "green", partial: "amber", pending: "amber", overdue: "red", void: "neutral" };
const filterClass = "h-9 rounded-[10px] border border-border/80 bg-[#FCF8F4] pl-3 pr-8 text-[12.5px] text-[#17211D] focus:outline-none";

export function PaymentsTable({ rows, periodLabel, isOwner }: { rows: InvoiceRow[]; periodLabel: string; isOwner: boolean }) {
  const t = useT();
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("");
  const groups = [...new Set(rows.map((r) => r.group))].sort();
  const filtered = useMemo(() => rows.filter((r) => (!group || r.group === group) && (!status || r.status === status)), [rows, group, status]);

  if (!rows.length) {
    return <EmptyState icon={Wallet} title={t("No invoices for {period}", { period: periodLabel })} description={t("Invoices are created when a student is enrolled, and for every active student when you run the monthly billing.")} />;
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 p-4">
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={filterClass}>
          <option value="">{t("{label}: All", { label: t("Group") })}</option>
          {groups.map((g) => <option key={g}>{g}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={filterClass}>
          <option value="">{t("{label}: All", { label: t("Status") })}</option>
          {["paid", "partial", "pending", "overdue", "void"].map((s) => <option key={s} value={s}>{t(s[0].toUpperCase() + s.slice(1))}</option>)}
        </select>
        <span className="ml-auto text-[12px] text-muted-foreground">{t("{n} records", { n: filtered.length })}</span>
      </div>
      <div className="overflow-x-auto">
        <CardTable className="w-full min-w-[920px] text-left">
          <thead>
            <tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Student", "Group", "Amount", "Due date", "Status", "Outstanding", "Last payment", "Parent", ""].map((h, i) => (
                <th key={i} className="px-4 py-3 font-medium first:pl-5">{h && t(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50 text-[12.5px]">
            {filtered.map((r) => (
              <tr key={r.id} className="hover:bg-white/50">
                <td className="py-3 pl-5 pr-4">
                  <Link href={`/students/${r.studentId}?tab=payments`} className="flex items-center gap-3 hover:underline">
                    <Avatar name={r.student} size="sm" />
                    <span className="text-[13px] font-medium text-[#17211D]">{r.student}</span>
                  </Link>
                </td>
                <td className="px-4 py-3 text-[#3B4A42]">{r.group}{r.plan && <p className="text-[11px] text-muted-foreground">{r.plan}</p>}</td>
                <td className="px-4 py-3">{formatUZS(r.amount)}</td>
                <td className="px-4 py-3 text-[#3B4A42]">{r.dueDate}</td>
                <td className="px-4 py-3">
                  <Badge tone={TONE[r.status]}>{t(r.status[0].toUpperCase() + r.status.slice(1))}</Badge>
                  {r.status === "void" && r.voidReason && <p className="mt-1 max-w-[180px] text-[11px] leading-snug text-muted-foreground">{r.voidReason}</p>}
                </td>
                <td className="px-4 py-3">{r.balance > 0 && r.status !== "void" ? formatUZS(r.balance) : "—"}</td>
                <td className="px-4 py-3 text-[#3B4A42]">
                  {r.lastPayment ? <Link href={`/payments/receipt/${r.lastPaymentId}`} target="_blank" className="hover:underline">{r.lastPayment}</Link> : "—"}
                </td>
                <td className="px-4 py-3 text-[#3B4A42]">{r.parent}</td>
                <td className="px-4 py-3 text-right">
                  {r.status !== "void" && (
                    <span className="inline-flex items-start gap-2">
                      {r.balance > 0 && <RemindButton invoiceId={r.id} remindedAt={r.remindedAt} />}
                      {r.balance > 0 && <RecordPayment compact invoiceId={r.id} student={r.student} balance={r.balance} period={r.dueDate.slice(0, 7)} />}
                      {isOwner && <RefundPayment compact payments={r.refundable} student={r.student} />}
                      {r.balance === r.amount && <VoidInvoice invoiceId={r.id} student={r.student} period={r.dueDate.slice(0, 7)} amount={r.amount} />}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </CardTable>
      </div>
    </>
  );
}
