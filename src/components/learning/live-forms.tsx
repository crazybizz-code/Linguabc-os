"use client";

import { useState } from "react";
import { FieldLabel } from "@/components/ui/dialog";
import { inputClass } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { setGroupLink, setLessonLink } from "@/app/(staff)/groups/[id]/live-actions";
import { useT } from "@/i18n/client";

function UrlField({ url, required }: { url: string | null; required?: boolean }) {
  const t = useT();
  return (
    <FieldLabel label={t("Meeting link")} hint={t("Google Meet, Zoom, Microsoft Teams, Yandex Telemost or any other https link.")}>
      <input name="url" type="url" required={required} maxLength={2000} defaultValue={url ?? ""} placeholder="https://" className={inputClass} />
    </FieldLabel>
  );
}

export function GroupLinkForm({ groupId, url }: { groupId: string; url: string | null }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t(url ? "Change link" : "Set link")} title={t("Online lessons")}
      description={t("Used for every lesson of the group, unless a lesson has its own setting. Leave it empty if the group meets in the classroom.")}
      submitLabel={t("Save")} action={setGroupLink}>
      <input type="hidden" name="group_id" value={groupId} />
      <UrlField url={url} />
    </FormDialog>
  );
}

export type LessonMode = "default" | "link" | "classroom";

export function LessonLinkForm({ lessonId, mode, url }: { lessonId: string; mode: LessonMode; url: string | null }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Online link")} title={t("Where is this lesson?")} description={t("If the lesson is today, the students are told about the change.")} submitLabel={t("Save")} action={setLessonLink}>
      <input type="hidden" name="lesson_id" value={lessonId} />
      <LessonFields mode={mode} url={url} />
    </FormDialog>
  );
}

function LessonFields({ mode: initial, url }: { mode: LessonMode; url: string | null }) {
  const t = useT();
  const [mode, setMode] = useState(initial);
  return (
    <>
      {([["default", "As usual for the group"], ["link", "Online, with its own link"], ["classroom", "In the classroom"]] as const).map(([v, label]) => (
        <label key={v} className="flex items-center gap-2.5 text-[13px]">
          <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} /> {t(label)}
        </label>
      ))}
      {mode === "link" && <UrlField url={url} required />}
    </>
  );
}
