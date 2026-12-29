import { Badge, type Tone } from "@/components/ui/primitives";
import type { T } from "@/i18n";
import { materialLabels } from "@/lib/library/labels";
import type { ReportLine } from "./actions";

const TONE: Record<string, Tone> = { create: "green", update: "blue", unchanged: "neutral", refused: "red" };
const LABEL: Record<string, string> = { create: "New", update: "Correction", unchanged: "Already imported", refused: "Refused" };

/** What a batch did, file by file. Never shows questions or answers: the report has none. */
export function ReportList({ lines, t }: { lines: ReportLine[]; t: T }) {
  return (
    <ul className="divide-y divide-border/60 rounded-[12px] border border-border/60">
      {lines.map((l, i) => (
        <li key={i} className="px-4 py-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[l.action]}>{t(LABEL[l.action])}</Badge>
            <span className="font-medium">{l.title ?? l.file ?? l.external_id}</span>
            <span className="text-[12px] text-muted-foreground">{[l.external_id, ...materialLabels(l.material ?? "", l.course).map((x) => t(x)), l.file].filter(Boolean).join(" · ")}</span>
          </div>
          {!!l.errors?.length && <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[12.5px] text-[#B4483D]">{l.errors.map((e, k) => <li key={k}>{e}</li>)}</ul>}
          {!!l.similar?.length && <p className="mt-1.5 text-[12.5px] text-[#9A5B1E]">{t("Repeats:")} {l.similar.map((x) => `${x.title} (${x.percent}%)`).join(", ")}</p>}
          {!!l.warnings?.length && <p className="mt-1.5 text-[12.5px] text-[#9A5B1E]">{t("Look at:")} {l.warnings.join("; ")}</p>}
        </li>
      ))}
    </ul>
  );
}
