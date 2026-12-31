"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Check, Loader2, Upload } from "lucide-react";
import { Badge, Card, buttonPrimary, cn } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { GROUP_FIELD_LABEL, checkGroupRows, guessGroupMapping, normaliseHeader, type GroupField } from "@/lib/import/group-rows";
import { parseDate } from "@/lib/import/student-rows";
import { importGroups, readGroupFile, type GroupImportResult } from "./actions";
import { CardTable } from "@/components/ui/card-table";

const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function GroupImport({ existingNames, branches, mentors }: { existingNames: string[]; branches: string[]; mentors: string[] }) {
  const t = useT();
  const [file, setFile] = useState<{ name: string; header: string[]; rows: { n: number; cells: string[] }[] } | null>(null);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Extract<GroupImportResult, { done: unknown }>>();
  const [pending, start] = useTransition();
  const ctx = useMemo(() => ({ existingNames: new Set(existingNames.map(normaliseHeader)), branches: branches.map(normaliseHeader), mentors: mentors.map(normaliseHeader), parseDate }),
    [existingNames, branches, mentors]);
  const mapping = useMemo(() => (file ? guessGroupMapping(file.header) : {}), [file]);
  const checked = useMemo(() => (file ? checkGroupRows(file.rows, mapping, ctx) : []), [file, mapping, ctx]);
  const ready = checked.filter((c) => c.problems.length === 0);

  if (result) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-full bg-[#E7EFE4]"><Check className="h-5 w-5 text-[#3F6B4A]" /></div>
          <p className="text-[15px] font-semibold">{t("{n} group(s) imported, with their lessons for the next 12 weeks.", { n: result.done.length })}</p></div>
        {result.failed.length > 0 && (
          <ul className="mt-4 space-y-1 text-[12.5px] text-[#B4483D]">{result.failed.map((f) => <li key={f.row}>{t("Row {n}", { n: f.row })}: {t(f.error)}</li>)}</ul>
        )}
        <Link href="/groups" className={cn(buttonPrimary, "mt-5")}>{t("Open Groups")}</Link>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <FormError message={error ? t(error) : undefined} />
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-[14px] border border-dashed border-border px-6 py-8 text-center hover:bg-white">
          {pending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6 text-[#3B4A42]" />}
          <span className="text-[13px] font-medium">{file ? file.name : t("Choose an Excel (.xlsx) or CSV file")}</span>
          <span className="text-[12px] text-muted-foreground">{t("Columns: Group name, Course, Branch, Teacher, Room, Capacity, Start date, Lesson days (Du/Chor/Ju, toq kunlar), Lesson time (18:00-19:30).")}</span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const form = new FormData(); form.set("file", f); setError(undefined);
            start(async () => { const r = await readGroupFile(form); if ("error" in r && r.error) { setError(r.error); setFile(null); } else if (!("error" in r) || !r.error) setFile({ name: f.name, header: (r as { header: string[] }).header, rows: (r as { rows: { n: number; cells: string[] }[] }).rows }); });
          }} />
        </label>
      </Card>

      {file && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5">
            <div className="text-[12.5px] text-muted-foreground">{t("Columns found:")} {(Object.keys(mapping) as GroupField[]).map((f) => t(GROUP_FIELD_LABEL[f])).join(", ") || "—"}</div>
            <div className="flex items-center gap-3">
              <Badge tone="green">{t("{n} ready", { n: ready.length })}</Badge>
              {checked.length > ready.length && <Badge tone="red">{t("{n} with problems", { n: checked.length - ready.length })}</Badge>}
              <button type="button" disabled={pending || ready.length === 0} className={buttonPrimary}
                onClick={() => start(async () => { const r = await importGroups(ready.map((c) => c.data)); if ("error" in r) setError(r.error); else setResult(r); })}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("Import {n} group(s)", { n: ready.length })}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <CardTable className="w-full min-w-[760px] text-left text-[12.5px]">
              <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
                {["Row", "Group name", "Course", "Teacher", "Lesson days", "Lesson time", "Start date", ""].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h && t(h)}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-border/50">
                {checked.slice(0, 500).map((c) => (
                  <tr key={c.n} className={c.problems.length ? "bg-[#F8E1DE]/40" : ""}>
                    <td className="px-4 py-2 text-muted-foreground">{c.n}</td>
                    <td className="px-4 py-2 font-medium">{c.data.name || "—"}</td>
                    <td className="px-4 py-2">{c.data.course || "—"}</td>
                    <td className="px-4 py-2">{c.data.mentor || "—"}</td>
                    <td className="px-4 py-2">{c.data.weekdays.map((d) => t(DAY[d])).join(", ") || "—"}</td>
                    <td className="px-4 py-2">{c.data.start_time ? `${c.data.start_time}–${c.data.end_time}` : "—"}</td>
                    <td className="px-4 py-2">{c.data.start_date ?? t("today")}</td>
                    <td className="px-4 py-2 text-[12px] text-[#B4483D]">{c.problems.map((p) => t(p)).join(" ")}</td>
                  </tr>
                ))}
              </tbody>
            </CardTable>
          </div>
        </Card>
      )}
    </div>
  );
}
