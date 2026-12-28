"use client";

import { useState } from "react";
import Link from "next/link";
import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { assignLibraryItem, type ActionState } from "../../../actions";
import { useT } from "@/i18n/client";

export type AssignGroup = { id: string; name: string; students: { id: string; name: string }[] };

export function AssignDialog({ itemId, groups, defaultDue, field = "item_id", action = assignLibraryItem, trigger = "Set as homework", about, aboutVars }: {
  itemId: string; groups: AssignGroup[]; defaultDue: string;
  /** What this one is, when the page offers several; `about`: said above the fields. */
  trigger?: string; about?: string; aboutVars?: Record<string, string | number>;
  field?: string; action?: (s: ActionState, f: FormData) => Promise<ActionState>;
}) {
  const t = useT();
  return (
    <FormDialog trigger={t(trigger)} title={t("Set as homework")} submitLabel={t("Assign")} action={action} width="max-w-[520px]"
      description={t("The students get it straight away in their student portal.")}
      success={(s) => (
        <div className="space-y-3 text-[13px]">
          <p className="rounded-[10px] bg-[#E7EFE4] px-3.5 py-3 text-[#3F6B4A]">{t("Assigned. Students can start now.")}</p>
          {s.id && <Link href={`/homework/${s.id}`} className="font-medium text-[#12392B] underline">{t("Track submissions")}</Link>}
        </div>
      )}>
      <input type="hidden" name={field} value={itemId} />
      {about && <p className="rounded-[10px] bg-[#F5ECE8] px-3 py-2.5 text-[12.5px]">{t(about, aboutVars)}</p>}
      {!groups.length && <p className="rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] text-[#9A5B1E]">{t("You don't have any active groups yet.")}</p>}
      <Who groups={groups} />
      <DueFields date={defaultDue} />
    </FormDialog>
  );
}

/** The whole group, or some of its students. Its own component, so it starts fresh each time the dialog opens. */
function Who({ groups }: { groups: AssignGroup[] }) {
  const t = useT();
  const [group, setGroup] = useState(groups[0]?.id ?? "");
  const [some, setSome] = useState(false);
  const students = groups.find((g) => g.id === group)?.students ?? [];
  return (
    <>
      <FieldLabel label={t("Group")}>
        <select name="group_id" required value={group} onChange={(e) => setGroup(e.target.value)} className={inputClass}>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
      </FieldLabel>
      <fieldset className="space-y-2 text-[13px]">
        <legend className="mb-1.5 text-[12.5px] font-medium">{t("For")}</legend>
        <label className="flex items-center gap-2"><input type="radio" name="for" value="group" checked={!some} onChange={() => setSome(false)} /> {t("Everyone in the group, also students who join later")}</label>
        <label className="flex items-center gap-2"><input type="radio" name="for" value="students" checked={some} onChange={() => setSome(true)} /> {t("Chosen students")}</label>
        {some && (
          <div key={group} className="grid max-h-[180px] gap-x-4 gap-y-1.5 overflow-y-auto rounded-[12px] border border-border/70 bg-white/40 p-3 sm:grid-cols-2">
            {students.length === 0 ? <p className="text-muted-foreground">{t("No students in this group yet.")}</p>
              : students.map((s) => <label key={s.id} className="flex items-center gap-2"><input type="checkbox" name="students" value={s.id} /> {s.name}</label>)}
          </div>
        )}
      </fieldset>
    </>
  );
}

/** Deadline and note, also for changing homework that is already set. */
export function DueFields({ date, time = "23:59", note = "" }: { date: string; time?: string; note?: string }) {
  const t = useT();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label={t("Due date")}><input name="due_date" type="date" required defaultValue={date} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Due time")}><input name="due_time" type="time" defaultValue={time} className={inputClass} /></FieldLabel>
      </div>
      <FieldLabel label={t("Note for students")} hint={t("Optional")}>
        <textarea name="note" rows={3} maxLength={2000} defaultValue={note} placeholder={t("e.g. Read it twice before answering.")} className={`${inputClass} h-auto py-2`} />
      </FieldLabel>
    </>
  );
}
