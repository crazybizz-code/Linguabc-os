"use client";

import { ActionButton } from "@/components/homework/action-button";
import { useT } from "@/i18n/client";
import { deleteDraft } from "./new/actions";

export function DeleteDraft({ id }: { id: string }) {
  const t = useT();
  return <ActionButton label={t("Delete")} sure={t("Delete this draft?")} run={() => deleteDraft(id)} />;
}
