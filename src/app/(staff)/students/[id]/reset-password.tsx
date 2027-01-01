"use client";

import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { startPasswordReset } from "../../actions";
import { useT } from "@/i18n/client";

/** Has a link for a new password sent to the Telegram the student connected (0097). Nobody here sees it. */
export function ResetPassword({ studentId, student }: { studentId: string; student: string }) {
  const t = useT();
  return (
    <FormDialog
      subtle
      trigger={t("Reset password")}
      title={t("New password for {name}", { name: student })}
      description={t("A link goes to the Telegram the student connected in their profile. They choose the password themselves; you see neither.")}
      submitLabel={t("Send the link")}
      action={startPasswordReset}
      width="max-w-[480px]"
      success={() => (
        <p role="status" className="text-[12.5px] leading-relaxed text-muted-foreground">
          {t("Sent to the student's Telegram. It works once, for 15 minutes, and asks for the login or phone number they log in with. Never ask them to show or forward it.")}
        </p>
      )}
    >
      <input type="hidden" name="student_id" value={studentId} />
      <FieldLabel label={t("How did you make sure it is the student?")} hint={t("Saved in the audit log with your name.")}>
        <select name="checked_by" required defaultValue="" className={inputClass}>
          <option value="" disabled>{t("Choose")}</option>
          <option value="in_person">{t("They are here in person")}</option>
          <option value="called_number">{t("I called the phone number in their record")}</option>
          <option value="parent">{t("Their parent confirmed it")}</option>
        </select>
      </FieldLabel>
    </FormDialog>
  );
}
