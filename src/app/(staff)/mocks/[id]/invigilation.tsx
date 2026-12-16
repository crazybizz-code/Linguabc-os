"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FieldLabel } from "@/components/ui/dialog";
import { Card, inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { recordMockIncident, setMockAttendance } from "../../actions";
import { INCIDENT_LABEL } from "../labels";


type Student = { student_id: string; name: string; absent: boolean; locked: boolean };
type Incident = { id: string; kind: string; note: string; student: string | null; by: string; at: string };

/**
 * Invigilation (founder decision, migration 0079): whoever runs the room marks
 * who came and records incidents. No scores here: those are the academic
 * team's. The database checks every call (record_mock_incident,
 * set_mock_attendance).
 */
export function Invigilation({ sessionId, students, incidents, showAttendance }: {
  sessionId: string; students: Student[]; incidents: Incident[]; showAttendance: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const toggle = (s: Student) => start(async () => {
    setError(undefined);
    const r = await setMockAttendance(sessionId, s.student_id, !s.absent);
    if (r?.error) setError(t(r.error));
    else router.refresh();
  });

  return (
    <Card className="p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">{t("Invigilation")}</h2>
        <FormDialog subtle trigger={t("Record an incident")} title={t("Record an incident")}
          description={t("Kept with the session for the academic team. Incidents cannot be edited later.")}
          submitLabel={t("Save")} action={recordMockIncident}>
          <input type="hidden" name="session_id" value={sessionId} />
          <FieldLabel label={t("Student")}>
            <select name="student_id" defaultValue="" className={inputClass}>
              <option value="">{t("The whole session")}</option>
              {students.map((s) => <option key={s.student_id} value={s.student_id}>{s.name}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("What happened")}>
            <select name="kind" required defaultValue="late_arrival" className={inputClass}>
              {Object.entries(INCIDENT_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Note")}>
            <input name="note" required minLength={3} maxLength={1000} placeholder={t("e.g. arrived 15 minutes late")} className={inputClass} />
          </FieldLabel>
        </FormDialog>
      </div>

      {showAttendance && students.length > 0 && (
        <ul className="divide-y divide-border/60 text-[13px]">
          {students.map((s) => (
            <li key={s.student_id} className="flex items-center justify-between gap-3 py-2">
              <span>{s.name}</span>
              <button type="button" disabled={pending || s.locked} onClick={() => toggle(s)}
                title={s.locked ? t("Scores are entered or sent: ask the academic team.") : undefined}
                className="rounded-[8px] border border-border/80 px-2.5 py-1 text-[12px] font-medium disabled:opacity-50">
                {s.absent ? t("Absent") : t("Present")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-[12px] text-[#B4483D]">{error}</p>}

      <div className="mt-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("Incidents")}</p>
        {incidents.length === 0 ? <p className="mt-1 text-[12.5px] text-muted-foreground">{t("None recorded.")}</p> : (
          <ul className="mt-1 space-y-2 text-[12.5px]">
            {incidents.map((i) => (
              <li key={i.id}>
                <span className="font-medium">{t(INCIDENT_LABEL[i.kind] ?? "Other")}</span>{i.student ? ` · ${i.student}` : ""} — {i.note}
                <span className="block text-[11.5px] text-muted-foreground">{i.by} · {i.at}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
