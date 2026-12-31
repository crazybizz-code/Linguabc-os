"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, Send } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { sendAnnouncement, type ActionState } from "../actions";
import { useT } from "@/i18n/client";
import { keepOnError } from "@/lib/forms";

function Submit() {
  const { pending } = useFormStatus();
  const t = useT();
  return (
    <button type="submit" disabled={pending} className={buttonPrimary}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {t("Send")}
    </button>
  );
}

/** Write to the whole centre (staff) or to one group. */
export function AnnounceForm({ groups, canCentre }: { groups: { id: string; name: string }[]; canCentre: boolean }) {
  const t = useT();
  const [state, action] = useActionState<ActionState, FormData>(sendAnnouncement, undefined);
  const [key, setKey] = useState(0);
  const [len, setLen] = useState(0);
  if (state?.ok) {
    return (
      <div className="space-y-3">
        <p className="rounded-[10px] bg-[#E3F0E8] px-3 py-2.5 text-[13px] text-[#1F5C3F]">
          {t("Sent to {n} students and parents. Parents linked to the Telegram bot get it there too.", { n: state.count ?? 0 })}
        </p>
        <button type="button" className="max-lg:min-h-9 text-[12.5px] font-medium underline" onClick={() => { setKey((k) => k + 1); setLen(0); action(new FormData()); }}>
          {t("Write another")}
        </button>
      </div>
    );
  }
  return (
    <form key={key} action={action} onReset={keepOnError(state)} className="space-y-4">
      <FormError message={state?.error ? t(state.error, state.errorVars) : undefined} />
      <FieldLabel label={t("To")}>
        <select name="to" required defaultValue={canCentre ? "centre" : groups[0]?.id} className={inputClass}>
          {canCentre && <option value="centre">{t("The whole centre (all students and parents)")}</option>}
          {groups.map((g) => <option key={g.id} value={g.id}>{t("Group: {name}", { name: g.name })}</option>)}
        </select>
      </FieldLabel>
      <FieldLabel label={t("Message")}>
        <textarea name="body" required minLength={3} maxLength={1000} rows={5} onChange={(e) => setLen(e.target.value.length)}
          placeholder={t("e.g. No lessons on 1 January. Lessons start again on 3 January.")} className={`${inputClass} h-auto py-2.5`} />
      </FieldLabel>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11.5px] text-muted-foreground">{len}/1000 · {t("Students and parents see it in the app; linked parents also get it on Telegram.")}</p>
        <Submit />
      </div>
    </form>
  );
}
