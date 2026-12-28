"use client";

import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { DueFields } from "../library/[id]/assign";
import { changeHomework, returnSubmission, withdrawHomework } from "./manage-actions";

export function ChangeDialog({ id, date, time, note }: { id: string; date: string; time: string; note: string }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Change deadline or note")} title={t("Change deadline or note")} submitLabel={t("Save")} action={changeHomework} width="max-w-[520px]"
      description={t("Students who have not handed it in yet are told about a new deadline.")}>
      <input type="hidden" name="homework_id" value={id} />
      <DueFields date={date} time={time} note={note} />
    </FormDialog>
  );
}

export function WithdrawDialog({ id, done }: { id: string; done: number }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Withdraw")} title={t("Withdraw this homework?")} submitLabel={t("Withdraw")} action={withdrawHomework} width="max-w-[520px]"
      description={done ? t("Nobody has to do it any more. {n} students handed it in: their answers and results stay.", { n: done }) : t("Nobody has to do it any more, and it does not count as missed. It cannot be undone; you can set the assignment again.")}>
      <input type="hidden" name="homework_id" value={id} />
      <FieldLabel label={t("Reason")} hint={t("Optional. The students see it.")}><input name="reason" maxLength={500} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

export function ReturnDialog({ submissionId, homeworkId, student }: { submissionId: string; homeworkId: string; student: string }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Return")} title={t("Return to {name} for correction", { name: student })} submitLabel={t("Return")} action={returnSubmission} width="max-w-[520px]"
      description={t("The student gets the answers back, corrects them and hands them in again. This attempt, its score and your feedback are kept.")}>
      <input type="hidden" name="submission_id" value={submissionId} />
      <input type="hidden" name="homework_id" value={homeworkId} />
      <FieldLabel label={t("What to correct")}><textarea name="note" required rows={4} maxLength={2000} className={`${inputClass} h-auto py-2`} /></FieldLabel>
    </FormDialog>
  );
}
