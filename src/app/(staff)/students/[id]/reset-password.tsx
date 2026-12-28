"use client";

import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { CopyLink } from "../../staff/invite-staff";
import { startPasswordReset } from "../../actions";
import { useT } from "@/i18n/client";

/** A one-hour link with which a student without an email chooses a new password (0095). */
export function ResetPassword({ studentId, student }: { studentId: string; student: string }) {
  const t = useT();
  return (
    <FormDialog
      subtle
      trigger={t("Reset password")}
      title={t("New password for {name}", { name: student })}
      description={t("You get a link to give to the student. They choose the password themselves; you never see it.")}
      submitLabel={t("Make the link")}
      action={startPasswordReset}
      width="max-w-[480px]"
      success={(s) => (
        <div className="space-y-3">
          <CopyLink link={s.link!} />
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            {t("Give it only to the student. It works once, for one hour, and asks for the phone number they log in with: it ends in {digits}.", { digits: s.phoneEnd ?? "" })}
          </p>
        </div>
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
