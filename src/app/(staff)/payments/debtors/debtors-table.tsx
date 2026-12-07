"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, PartyPopper } from "lucide-react";
import { Avatar, Badge, EmptyState, cn, formatUZS } from "@/components/ui/primitives";
import { RecordPayment } from "../record-payment";
import { RemindButton } from "../remind-button";
import { useT } from "@/i18n/client";

export type DebtorInvoice = { id: string; period: string; label: string; group: string; dueDate: string; amount: number; balance: number; days: number; remindedAt: string | null };
export type DebtorRow = {
  studentId: string;
  student: string;
  phone: string | null;
  parent: string | null;
  parentPhone: string | null;
  groups: string[];
  total: number;
  daysOverdue: number;
  lastPayment: string | null;
  invoices: DebtorInvoice[];
};

const filterClass = "h-9 rounded-[10px] border border-border/80 bg-[#FCF8F4] pl-3 pr-8 text-[12.5px] text-[#17211D] focus:outline-none";
const AGES = [0, 30, 60, 90];

/** One cell for a CSV opened by Excel set to Russian or Uzbek (semicolon lists). */
const cell = (v: string | number | null) => {
  if (typeof v === "number") return String(v);
  // Text starting with = + - @ would run as a formula in Excel (phones start with +): a leading tab keeps it text.
  const s = (v ?? "").replace(/^[=+\-@]/, "\t$&");
  return /[";\n\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function DebtorsTable({ rows, today }: { rows: DebtorRow[]; today: string }) {
  const t = useT();
  const [group, setGroup] = useState("");
  const [age, setAge] = useState(0);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = useMemo(() => [...new Set(rows.flatMap((r) => r.groups))].sort(), [rows]);

  // With a group chosen, only that group's invoices count towards the total.
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .map((r) => {
        if (!group) return r;
        const invoices = r.invoices.filter((i) => i.group === group);
        return { ...r, invoices, groups: [group], total: invoices.reduce((a, i) => a + i.balance, 0), daysOverdue: invoices[0]?.days ?? 0 };
      })
      .filter((r) => r.invoices.length && r.daysOverdue >= age)
      .filter((r) => !needle || [r.student, r.parent, r.phone, r.parentPhone].some((v) => v?.toLowerCase().includes(needle)));
  }, [rows, group, age, q]);

  const total = filtered.reduce((a, r) => a + r.total, 0);
  const old = filtered.filter((r) => r.daysOverdue >= 60);
  const months = (r: DebtorRow) => [...new Set(r.invoices.map((i) => i.period.slice(0, 7)))].sort();

  function exportCsv() {
    const head = [t("Student"), t("Phone"), t("Parent"), t("Parent phone"), t("Group"), t("Months"), t("Days overdue"), t("Owes (UZS)"), t("Last payment")];
    const lines = filtered.map((r) => [r.student, r.phone, r.parent, r.parentPhone, r.groups.join(", "), months(r).join(", "), r.daysOverdue, r.total, r.lastPayment]);
    const csv = "﻿" + [head, ...lines].map((l) => l.map(cell).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `debtors-${today}${group ? `-${group.replace(/[^\p{L}\p{N}]+/gu, "-")}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!rows.length) {
    return <EmptyState icon={PartyPopper} title={t("No debtors")} description={t("Every fee that is past its due date has been paid.")} />;
  }
  return (
    <>
      <div className="grid grid-cols-1 divide-border/60 border-b border-border/60 sm:grid-cols-3 sm:divide-x">
        {[
          { label: t("Total owed"), value: formatUZS(total), hint: t("{n} students", { n: filtered.length }), red: total > 0 },
          { label: t("60+ days late"), value: formatUZS(old.reduce((a, r) => a + r.total, 0)), hint: t("{n} students", { n: old.length }), red: old.length > 0 },
          { label: t("Unpaid months"), value: String(filtered.reduce((a, r) => a + r.invoices.length, 0)), hint: t("invoices past due"), red: false },
        ].map((k) => (
          <div key={k.label} className="p-5">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{k.label}</p>
            <p className={cn("mt-2 text-[22px] font-semibold tracking-[-0.03em]", k.red && "text-[#B4483D]")}>{k.value}</p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">{k.hint}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 p-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search name or phone")} className={cn(filterClass, "w-[200px] pr-3")} />
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={filterClass}>
          <option value="">{t("{label}: All", { label: t("Group") })}</option>
          {groups.map((g) => <option key={g}>{g}</option>)}
        </select>
        <select value={age} onChange={(e) => setAge(Number(e.target.value))} className={filterClass}>
          {AGES.map((d) => <option key={d} value={d}>{d ? t("{n}+ days late", { n: d }) : t("Any delay")}</option>)}
        </select>
        <span className="ml-auto text-[12px] text-muted-foreground">{t("{n} records", { n: filtered.length })}</span>
        <button type="button" onClick={exportCsv} disabled={!filtered.length}
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border/80 bg-[#FCF8F4] px-3 text-[12.5px] font-medium text-[#17211D] hover:bg-white disabled:opacity-60">
          <Download className="h-4 w-4" /> {t("Export to Excel")}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] text-left">
          <thead>
            <tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Student", "Group", "Months", "Days overdue", "Owes", "Last payment", "Parent"].map((h) => (
                <th key={h} className="px-4 py-3 font-medium first:pl-5">{t(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50 text-[12.5px]">
            {filtered.map((r) => {
              const isOpen = open.has(r.studentId);
              const toggle = () => setOpen((s) => { const n = new Set(s); if (isOpen) n.delete(r.studentId); else n.add(r.studentId); return n; });
              return (
                <Fragment key={r.studentId}>
                  <tr className="cursor-pointer hover:bg-white/50" onClick={toggle}>
                    <td className="py-3 pl-5 pr-4">
                      <span className="flex items-center gap-2">
                        {isOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                        <Avatar name={r.student} size="sm" />
                        <span>
                          <Link href={`/students/${r.studentId}?tab=payments`} onClick={(e) => e.stopPropagation()} className="block text-[13px] font-medium text-[#17211D] hover:underline">{r.student}</Link>
                          {r.phone && <span className="text-[11px] text-muted-foreground">{r.phone}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#3B4A42]">{r.groups.join(", ")}</td>
                    <td className="px-4 py-3">{r.invoices.length}</td>
                    <td className="px-4 py-3"><Badge tone={r.daysOverdue >= 60 ? "red" : "amber"}>{t("{n} days", { n: r.daysOverdue })}</Badge></td>
                    <td className="px-4 py-3 font-semibold text-[#B4483D]">{formatUZS(r.total)}</td>
                    <td className="px-4 py-3 text-[#3B4A42]">{r.lastPayment ?? t("Never")}</td>
                    <td className="px-4 py-3 text-[#3B4A42]">
                      {r.parent ?? "—"}
                      {r.parentPhone && <span className="block text-[11px] text-muted-foreground">{r.parentPhone}</span>}
                    </td>
                  </tr>
                  {isOpen && r.invoices.map((i) => (
                    <tr key={i.id} className="bg-[#FAF5F0]">
                      <td className="py-2.5 pl-16 pr-4 text-[#3B4A42]">{i.label}</td>
                      <td className="px-4 py-2.5 text-[#3B4A42]">{i.group}</td>
                      <td className="px-4 py-2.5 text-[#3B4A42]" colSpan={2}>{t("Due {date}", { date: i.dueDate })}</td>
                      <td className="px-4 py-2.5">{formatUZS(i.balance)}{i.balance < i.amount && <span className="block text-[11px] text-muted-foreground">{t("of {amount}", { amount: formatUZS(i.amount) })}</span>}</td>
                      <td className="px-4 py-2.5 text-right" colSpan={2}>
                        <span className="inline-flex items-start gap-2">
                          <RemindButton invoiceId={i.id} remindedAt={i.remindedAt} />
                          <RecordPayment compact invoiceId={i.id} student={r.student} balance={i.balance} period={i.period.slice(0, 7)} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
