"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { setAssignmentWeight } from "./weight-action";

/**
 * How the homework score combines the auto-marked questions and the written
 * or spoken answers. Default: by marks (each question's maximum marks). A
 * weight fixes the share of the auto-marked part instead. The score itself
 * is always computed in the database.
 */
export function WeightControl({ assignmentId, weight, objectiveMarks, subjectiveMarks }: {
  assignmentId: string; weight: number | null; objectiveMarks: number; subjectiveMarks: number;
}) {
  const t = useT();
  const [mode, setMode] = useState<"marks" | "weight">(weight == null ? "marks" : "weight");
  const [value, setValue] = useState(String(weight ?? Math.round((100 * objectiveMarks) / Math.max(objectiveMarks + subjectiveMarks, 1))));
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const [pending, start] = useTransition();
  const save = (w: number | null) => start(async () => {
    setMsg(undefined);
    const r = await setAssignmentWeight(assignmentId, w);
    setMsg(r.error ? { error: r.error } : { ok: t("Saved. It applies to results computed from now on.") });
  });
  return (
    <div className="space-y-2 text-[12.5px]">
      <label className="flex gap-2">
        <input type="radio" checked={mode === "marks"} onChange={() => { setMode("marks"); save(null); }} disabled={pending} />
        <span>{t("By marks: {a} for auto-marked questions, {b} for written and spoken answers", { a: objectiveMarks, b: subjectiveMarks })}</span>
      </label>
      <label className="flex flex-wrap items-center gap-2">
        <input type="radio" checked={mode === "weight"} onChange={() => setMode("weight")} disabled={pending} />
        <span>{t("Fixed share for auto-marked questions")}</span>
        <input type="number" min={0} max={100} step={1} value={value} onChange={(e) => setValue(e.target.value)} disabled={mode !== "weight" || pending}
          className="h-8 w-20 rounded-[8px] border border-border/80 bg-[#FCF8F4] px-2" />%
        <button type="button" disabled={mode !== "weight" || pending} onClick={() => save(Math.min(Math.max(Math.round(Number(value) || 0), 0), 100))}
          className="h-8 rounded-[9px] border border-border/80 px-3 font-medium disabled:opacity-50">
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("Save")}
        </button>
      </label>
      {msg?.error && <p className="text-[#B4483D]">{t(msg.error)}</p>}
      {msg?.ok && <p className="text-[#3F6B4A]">{msg.ok}</p>}
    </div>
  );
}
