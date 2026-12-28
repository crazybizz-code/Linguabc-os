"use client";

import { ActionButton } from "@/components/homework/action-button";
import { useT } from "@/i18n/client";
import { archiveAssignment } from "../../new/actions";

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const t = useT();
  return <ActionButton label={t(archived ? "Bring back" : "Archive")} sure={archived ? undefined : t("It cannot be set again until you bring it back. Homework already set goes on.")} run={() => archiveAssignment(id, !archived)} />;
}
