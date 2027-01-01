"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Check, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Badge, Card, buttonPrimary, buttonSecondary, cn, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { parseDiscount, parseDueDay, parseFee } from "@/lib/fees";
import { FIELDS, FIELD_LABEL, checkRows, guessMapping, type Checked, type Field, type Mapping } from "@/lib/import/student-rows";
import { LoginMaker } from "../login-maker";
import { importStudents, readStudentFile, type ImportResult } from "./actions";
import { CardTable } from "@/components/ui/card-table";

type Group = { id: string; name: string; branch_id: string | null; seatsLeft: number | null };
const PARSERS = { parseFee, parseDiscount, parseDueDay };
const TEMPLATE = [
  ["Full name", "Phone", "Date of birth", "Parent name", "Parent phone", "Relationship", "Group", "Monthly fee", "Discount %", "Due day", "Branch"],
  ["Aziza Karimova", "+998 90 123 45 67", "31.05.2012", "Malika Karimova", "+998 91 765 43 21", "mother", "IELTS B2 Evening", "450000", "0", "5", ""],
];

export function ImportWizard({ groups, branches, existingPhones, existingNames, site }: {
  groups: Group[]; branches: { id: string; name: string }[]; existingPhones: [string, string[]][]; existingNames: string[]; site: string;
}) {
  const t = useT();
  const [file, setFile] = useState<{ name: string; header: string[]; rows: { n: number; cells: string[] }[] } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [thisMonth, setThisMonth] = useState<"owed" | "paid" | "">("");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Extract<ImportResult, { done: unknown }> & { skipped: number; names: Map<number, { name: string; group: string | null }> }>();
  const [pending, start] = useTransition();

  const ctx = useMemo(() => ({ groups, branches, existingPhones: new Map(existingPhones), existingNames: new Set(existingNames) }),
    [groups, branches, existingPhones, existingNames]);

  const checked: Checked[] = useMemo(() => {
    if (!file) return [];
    const out = checkRows(file.rows, mapping, ctx, PARSERS);
    // Seats: rows beyond a group's free places would fail, so show it now.
    const left = new Map(groups.map((g) => [g.id, g.seatsLeft]));
    for (const c of out) {
      const id = c.data.group_id;
      if (!id || c.problems.length) continue;
      const n = left.get(id);
      if (n == null) continue;
      if (n <= 0) c.problems.push({ text: "The group is full." });
      else left.set(id, n - 1);
    }
    return out;
  }, [file, mapping, ctx, groups]);

  const ready = checked.filter((c) => c.problems.length === 0);
  const withGroup = ready.filter((c) => c.data.group_id).length;
  const shown = (onlyProblems ? checked.filter((c) => c.problems.length) : checked).slice(0, 300);

  const upload = (f: File | undefined) => {
    if (!f) return;
    setError(undefined);
    const form = new FormData();
    form.set("file", f);
    start(async () => {
      const res = await readStudentFile(form);
      if (res.error !== undefined) { setError(res.error); return; }
      setFile({ name: f.name, header: res.header, rows: res.rows });
      setMapping(guessMapping(res.header));
    });
  };

  const [progress, setProgress] = useState(0);
  // Batches of 100 keep each database call short; a re-run skips rows already saved.
  const runImport = () => {
    setError(undefined);
    start(async () => {
      const rows = ready.map((c) => c.data);
      const done: { row: number; id: string }[] = [];
      const names = new Map(ready.map((c) => [c.data.row, { name: c.data.full_name, group: c.group }]));
      const failed: { row: number; error: string }[] = [];
      for (let i = 0; i < rows.length; i += 100) {
        setProgress(i);
        const res = await importStudents(rows.slice(i, i + 100), thisMonth === "paid" ? "paid" : "owed");
        if ("error" in res) {
          setError(res.error);
          if (done.length) setResult({ done, failed, names, skipped: checked.length - ready.length + rows.length - i });
          return;
        }
        done.push(...res.done); failed.push(...res.failed);
      }
      setResult({ done, failed, names, skipped: checked.length - ready.length });
    });
  };

  const template = () => {
    const csv = TEMPLATE.map((r) => r.map((c) => (/[",;\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "jamy-students-template.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  if (result) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E7EFE4]"><Check className="h-5 w-5 text-[#3F6B4A]" /></div>
          <div>
            <p className="text-[15px] font-semibold">{t("{n} students imported", { n: result.done.length })}</p>
            {result.failed.length + result.skipped > 0 && <p className="text-[12.5px] text-[#B4483D]">{t("{n} rows were not imported", { n: result.failed.length + result.skipped })}</p>}
          </div>
        </div>
        {result.failed.length > 0 && (
          <ul className="mt-4 space-y-1 text-[12.5px]">
            {result.failed.map((f) => <li key={f.row}>{t("Row {row}", { row: f.row })}: {t(f.error)}</li>)}
          </ul>
        )}
        {result.failed.length + result.skipped > 0 && <p className="mt-4 text-[12.5px] text-muted-foreground">{t("Fix those rows in the file and upload it again. Students already imported are skipped.")}</p>}
        {result.done.length > 0 && (
          <div className="mt-5 border-t border-border/60 pt-5">
            <LoginMaker all site={site} students={result.done.map((d) => ({ id: d.id, name: result.names.get(d.row)?.name ?? "", group: result.names.get(d.row)?.group ?? null }))} />
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <Link href="/students" className={buttonPrimary}>{t("Open students")}</Link>
          <button type="button" data-leaves className={buttonSecondary} onClick={() => { setResult(undefined); setFile(null); setThisMonth(""); }}>{t("Import another file")}</button>
        </div>
      </Card>
    );
  }

  if (!file) {
    return (
      <Card className="p-6">
        <FormError message={error ? t(error) : undefined} />
        <label className={cn("flex cursor-pointer flex-col items-center rounded-[14px] border-2 border-dashed border-border/80 px-6 py-12 text-center hover:bg-white", pending && "opacity-60")}>
          {pending ? <Loader2 className="h-7 w-7 animate-spin text-[#12392B]" /> : <Upload className="h-7 w-7 text-[#12392B]" strokeWidth={1.7} />}
          <span className="mt-3 text-[14px] font-semibold">{t("Choose an Excel or CSV file")}</span>
          <span className="mt-1 max-w-md text-[12.5px] text-muted-foreground">
            {t("One student per row, with a header row on top. Columns are matched by their names, in English, Uzbek or Russian. Up to 2,000 students and 4 MB.")}
          </span>
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
            disabled={pending} onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button type="button" onClick={template} className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#12392B] underline">
          <Download className="h-3.5 w-3.5" /> {t("Download a template")}
        </button>
      </Card>
    );
  }

  const columns = file.header.map((h, i) => ({ i, label: h || t("Column {n}", { n: i + 1 }) }));
  const show = (f: Field, c: Checked) => {
    const d = c.data;
    if (f === "group") return c.group ?? "";
    if (f === "branch") return branches.find((b) => b.id === d.branch_id)?.name ?? "";
    if (f === "parent_relationship") return d.parent_relationship ? t(d.parent_relationship[0].toUpperCase() + d.parent_relationship.slice(1)) : "";
    const v = d[f as keyof typeof d];
    return v == null ? "" : String(v);
  };
  const visibleFields = FIELDS.filter((f) => mapping[f] != null);

  return (
    <div className="space-y-4">
      <FormError message={error ? t(error) : undefined} />
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <FileSpreadsheet className="h-4 w-4 text-[#12392B]" /> {file.name}
            <span className="font-normal text-muted-foreground">· {t("{n} rows", { n: file.rows.length })}</span>
          </div>
          <button type="button" className="max-lg:min-h-9 text-[12.5px] text-[#12392B] underline" onClick={() => setFile(null)}>{t("Choose another file")}</button>
        </div>
        <p className="mt-4 text-[12.5px] text-muted-foreground">{t("Check which column holds what. Only the name is required.")}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {FIELDS.map((f) => (
            <label key={f} className="block text-[12px]">
              <span className="mb-1 block font-medium text-[#3B4A42]">{t(FIELD_LABEL[f])}{f === "full_name" ? " *" : ""}</span>
              <select className={inputClass} value={mapping[f] ?? ""}
                onChange={(e) => setMapping((m) => ({ ...m, [f]: e.target.value === "" ? undefined : Number(e.target.value) }))}>
                <option value="">{t("Not in the file")}</option>
                {columns.map((c) => <option key={c.i} value={c.i}>{c.label}</option>)}
              </select>
            </label>
          ))}
        </div>
      </Card>

      {withGroup > 0 && (
        <Card className="p-5">
          <p className="text-[13.5px] font-semibold">{t("This month's fee")}</p>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {t("Students with a group get this month's invoice, as with Add student. If families already paid this month before Jamy, the invoice is cancelled with the reason \"Paid before Jamy\" and billing starts next month.")}
          </p>
          <div className="mt-3 flex flex-wrap gap-4 text-[13px]">
            <label className="flex items-center gap-2"><input type="radio" name="this_month" checked={thisMonth === "owed"} onChange={() => setThisMonth("owed")} /> {t("Families still owe this month")}</label>
            <label className="flex items-center gap-2"><input type="radio" name="this_month" checked={thisMonth === "paid"} onChange={() => setThisMonth("paid")} /> {t("This month is already paid")}</label>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <Badge tone="green">{t("{n} ready", { n: ready.length })}</Badge>
            {checked.length - ready.length > 0 && <Badge tone="red">{t("{n} with problems (skipped)", { n: checked.length - ready.length })}</Badge>}
            <label className="ml-2 flex items-center gap-1.5"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> {t("Show only problems")}</label>
          </div>
          <button type="button" className={buttonPrimary} disabled={pending || ready.length === 0 || (withGroup > 0 && !thisMonth)} onClick={runImport}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {pending && progress > 0 ? t("{done} of {n}…", { done: progress, n: ready.length }) : t("Import {n} students", { n: ready.length })}
          </button>
        </div>
        {withGroup > 0 && !thisMonth && <p className="border-b border-border/60 bg-[#FBEEDC] px-4 py-2 text-[12px] text-[#9A5B1E]">{t("Choose what happens with this month's fee first.")}</p>}
        <div className="overflow-x-auto">
          <CardTable className="w-full min-w-[720px] text-left text-[12.5px]">
            <thead className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.08em] text-[#5F6B66]">
              <tr>
                <th className="px-3 py-2.5 font-medium">{t("Row")}</th>
                {visibleFields.map((f) => <th key={f} className="px-3 py-2.5 font-medium">{t(FIELD_LABEL[f])}</th>)}
                <th className="min-w-[240px] px-3 py-2.5 font-medium">{t("Check")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.data.row} className={cn("border-b border-border/40 last:border-0", c.problems.length > 0 && "bg-[#FBF1EF]")}>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{c.data.row}</td>
                  {visibleFields.map((f) => <td key={f} className="max-w-[180px] truncate px-3 py-2">{show(f, c)}</td>)}
                  <td className="px-3 py-2">
                    {c.problems.length === 0
                      ? <span className="text-[#3F6B4A]">{t("Ready")}{c.notes.length > 0 && <span className="text-[#9A5B1E]"> · {c.notes.map((p) => t(p.text, p.vars)).join(" ")}</span>}</span>
                      : <span className="text-[#B4483D]">{c.problems.map((p) => t(p.text, p.vars)).join(" ")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
        {(onlyProblems ? checked.length - ready.length : checked.length) > shown.length && (
          <p className="border-t border-border/60 px-4 py-2.5 text-[12px] text-muted-foreground">{t("Showing the first 300 rows. All rows are checked and imported.")}</p>
        )}
      </Card>
    </div>
  );
}
