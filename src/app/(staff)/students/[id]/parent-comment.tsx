"use client";

import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { addStudentComment } from "../../actions";
import { useT } from "@/i18n/client";

/** Optional note from the teacher to this student's parents (0070). */
export function ParentComment({ studentId, name }: { studentId: string; name: string }) {
  const t = useT();
  return (
    <FormDialog trigger={t("Comment for parents")} title={t("Comment for {name}'s parents", { name })}
      description={t("Parents see it in the app and on Telegram if they are linked. Write what they can act on, for example what improved and what to practise at home.")}
      submitLabel={t("Send")} action={addStudentComment}>
      <input type="hidden" name="student_id" value={studentId} />
      <FieldLabel label={t("Comment")}>
        <textarea name="body" required minLength={3} maxLength={1000} rows={5} className={`${inputClass} h-auto py-2.5`}
          placeholder={t("e.g. Speaking improved this month. Needs more topic vocabulary: 10 new words a week at home would help.")} />
      </FieldLabel>
    </FormDialog>
  );
}
