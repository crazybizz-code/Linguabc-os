"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";
import { Credential } from "../credential";
import { replaceStudentPassword } from "../login-actions";

/** The owner makes another temporary password (0115). It stays in the page, not in the window, so a stray tap can't lose it. */
export function ReplacePassword({ studentId, student, site }: { studentId: string; student: string; site: string }) {
  const t = useT(), router = useRouter();
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const [made, setMade] = useState<{ login: string; password: string }>();
  if (made) {
    return (
      <div className="w-[380px] max-w-full">
        <p role="status" className="mb-2 rounded-[10px] bg-[#FBEEDC] px-3 py-2 text-[12px] leading-relaxed text-[#7A4A17]">{t("This password is shown only now. Every device of the student was signed out, and the family was told.")}</p>
        <Credential name={student} login={made.login} password={made.password} site={site} />
        <button type="button" className={`${buttonSecondary} mt-2`} onClick={() => { setMade(undefined); router.refresh(); }}>{t("Done")}</button>
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => { setRound((r) => r + 1); setOpen(true); }} className="h-8 rounded-[9px] border border-border/80 px-3 text-[12px] font-medium text-[#17211D] hover:bg-white max-lg:h-11">{t("New temporary password")}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("New temporary password for {name}", { name: student })} width="max-w-[480px]"
        description={t("Only for a student who can't use Telegram to get back in. The old password stops working, every device is signed out, and the student and parents are told.")}>
        <Form key={round} studentId={studentId} onMade={(m) => { setOpen(false); setMade(m); }} />
      </Dialog>
    </>
  );
}

function Form({ studentId, onMade }: { studentId: string; onMade: (m: { login: string; password: string }) => void }) {
  const t = useT();
  const [state, action, pending] = useActionState(replaceStudentPassword, undefined);
  useEffect(() => { if (state?.made) onMade(state.made); }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps -- once per answer
  return (
    <form action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error && t(state.error)} />
      <input type="hidden" name="student_id" value={studentId} />
      <FieldLabel label={t("How did you make sure it is the student?")} hint={t("Saved in the audit log with your name.")}>
        <select name="checked_by" required defaultValue="" className={inputClass}>
          <option value="" disabled>{t("Choose")}</option>
          <option value="in_person">{t("They are here in person")}</option>
          <option value="called_number">{t("I called the phone number in their record")}</option>
          <option value="parent">{t("Their parent confirmed it")}</option>
        </select>
      </FieldLabel>
      <label className="flex min-h-11 items-center gap-2 text-[12.5px]"><input type="checkbox" name="telegram_lost" value="1" /> {t("They connected Telegram, but can't use it any more (it will be disconnected)")}</label>
      <div className="flex justify-end"><button type="submit" disabled={pending} className={buttonPrimary}>{t("Make the password")}</button></div>
    </form>
  );
}
