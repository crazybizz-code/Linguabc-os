import { Badge, Card } from "@/components/ui/primitives";
import { FormDialog } from "@/components/workspace/form-dialog";
import { localDateISO } from "@/lib/dates";
import { saveStorageCleanup } from "./storage-actions";

type T = (k: string, v?: Record<string, string | number>) => string;
export type Cleanup = {
  delete_on: boolean; min_age_days: number; wait_days: number;
  buckets: { bucket: string; waiting: number; waiting_bytes: number; ready: number; deleting: number; deleted: number; deleted_bytes: number; last_deleted: string | null }[];
  oldest: { bucket: string; center: string; bytes: number | null; uploaded_at: string; found_at: string }[];
};
const NAMES: Record<string, string> = { "homework-files": "Homework pictures and files", "listening-audio": "Listening recordings", "speaking-answers": "Students' spoken answers", "learning-materials": "Group materials" };
const mb = (b: number) => `${(b / 1_048_576).toFixed(1)} MB`;

/** Uploads nobody uses (0105): what was found, and the switch that lets the server remove them. */
export function StorageCard({ t, c }: { t: T; c: Cleanup }) {
  const row = "border-t border-border/50 py-2 pr-4 tabular-nums";
  return (
    <Card className="space-y-3 p-5 text-[12.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{t("Unused uploads")} <Badge tone={c.delete_on ? "green" : "neutral"}>{t(c.delete_on ? "Deleting is on" : "Only listed, nothing is deleted")}</Badge></h2>
        <FormDialog subtle trigger={t(c.delete_on ? "Stop deleting" : "Start deleting")} title={t(c.delete_on ? "Stop deleting unused uploads" : "Delete unused uploads")} submitLabel={t(c.delete_on ? "Stop deleting" : "Start deleting")} action={saveStorageCleanup}
          description={t(c.delete_on ? "Files are still listed, but none is deleted." : "Every night, files on this list for {n} days are looked for once more and then deleted for good. First take a backup that includes the files.", { n: c.wait_days })}>
          <input type="hidden" name="on" value={String(!c.delete_on)} />
        </FormDialog>
      </div>
      <p className="max-w-[820px] text-muted-foreground">{t("Files older than {a} days that no homework, draft, answer, earlier attempt, result or material uses, for example when a page was closed before saving. A file that is used again leaves the list.", { a: c.min_age_days })}</p>
      {c.buckets.length === 0 ? <p className="text-muted-foreground">{t("No unused files found so far.")}</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left">
          <thead><tr className="text-muted-foreground">{["Files", "Waiting", "Ready to delete", "Deleted"].map((h) => <th key={h} className="py-1.5 pr-4 font-medium">{t(h)}</th>)}</tr></thead>
          <tbody>{c.buckets.map((b) => (
            <tr key={b.bucket}><td className={row}>{t(NAMES[b.bucket] ?? b.bucket)}</td><td className={row}>{b.waiting} · {mb(b.waiting_bytes)}</td><td className={row}>{b.ready + b.deleting}</td><td className={row}>{b.deleted} · {mb(b.deleted_bytes)}</td></tr>))}</tbody>
        </table></div>)}
      {c.oldest.length > 0 && (
        <details><summary className="cursor-pointer font-medium">{t("The oldest on the list")}</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">{c.oldest.map((o, i) => <li key={i}>{t(NAMES[o.bucket] ?? o.bucket)} · {o.center} · {o.bytes == null ? "—" : mb(o.bytes)} · {localDateISO(o.uploaded_at)}</li>)}</ul>
        </details>)}
    </Card>
  );
}
