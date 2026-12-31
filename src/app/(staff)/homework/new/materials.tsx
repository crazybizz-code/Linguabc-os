"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { FileText, ImagePlus, Loader2, Table2, Trash2, Upload } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { buttonSecondary, cn, inputClass } from "@/components/ui/primitives";
import { TaskFigure } from "@/components/questions/figure";
import { SignedAudio, SignedImage } from "@/components/homework/signed";
import { dropFile, uploadHomeworkFile } from "@/components/homework/upload";
import { accept, AUDIO_BUCKET, isPicture, MAX_FILES, type HomeworkFile, type Picture } from "@/lib/homework/files";
import { blankFigure, figureOf, figureProblem, type Figure, type FigureDraft } from "@/lib/exams";
import { useT } from "@/i18n/client";

/** The centre whose folder files go to; `busy` holds saving back while one is on its way. */
type Studio = { centerId: string; /** Why no recording can be generated, or null. */ noVoice: string | null };
export type { Studio };
const Ctx = createContext<Studio & { busy: (n: 1 | -1) => void }>({ centerId: "", noVoice: null, busy: () => undefined });
export function Materials({ studio, busy, children }: { studio: Studio; busy: (n: 1 | -1) => void; children: ReactNode }) {
  return <Ctx.Provider value={{ ...studio, busy }}>{children}</Ctx.Provider>;
}
export const useStudio = () => useContext(Ctx);

const area = `${inputClass} h-auto py-2 leading-relaxed`;
const plain = "inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-border/80 bg-[#FCF8F4] px-3 text-[12.5px] font-medium hover:bg-white disabled:opacity-60";

/** One button that takes a file, uploads it and hands back where it is. */
function FileButton({ kinds, label, icon, onFile, className }: { kinds: ("picture" | "document" | "audio")[]; label: string; icon: ReactNode; onFile: (f: HomeworkFile) => void; className?: string }) {
  const t = useT();
  const id = useId();
  const { centerId, busy } = useStudio();
  const [up, setUp] = useState(false);
  const [error, setError] = useState<string>();
  const take = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setUp(true); setError(undefined); busy(1);
    const r = await uploadHomeworkFile(centerId, file, kinds);
    setUp(false); busy(-1);
    if (r.file) onFile(r.file); else setError(t(r.error!));
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input id={id} type="file" accept={accept(...kinds)} disabled={up} className="peer sr-only" onChange={(e) => void take(e.currentTarget)} />
      <label htmlFor={id} className={cn(className ?? plain, "cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-[#12392B]", up && "pointer-events-none opacity-60")}>
        {up ? <Loader2 className="h-4 w-4 animate-spin" /> : icon} {t(up ? "Uploading…" : label)}
      </label>
      {error && <span role="alert" className="text-[12px] text-[#B4483D]">{error}</span>}
    </span>
  );
}

const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="shrink-0 rounded-[8px] p-1.5 text-muted-foreground hover:bg-[#F8E1DE] hover:text-[#B4483D]"><Trash2 className="h-4 w-4" /></button>
);

export function PictureField({ value, onChange, label = "Add a picture" }: { value: Picture | undefined; onChange: (p: Picture | undefined) => void; label?: string }) {
  const t = useT();
  if (!value) return <FileButton kinds={["picture"]} label={label} icon={<ImagePlus className="h-4 w-4" />} onFile={({ path, w, h }) => onChange({ path, w, h })} />;
  return (
    <div className="w-full space-y-2 rounded-[12px] border border-border/70 bg-white/40 p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 [&_img]:max-h-[320px]"><SignedImage key={value.path} picture={value} /></div>
        <RemoveButton label={t("Remove the picture")} onClick={() => { dropFile(value.path); onChange(undefined); }} />
      </div>
      <FieldLabel label={t("What the picture shows")} hint={t("Optional. Read out to students who cannot see it, and given to the AI if it checks the answer: it cannot see pictures. Students can read it, so do not give the answer away.")}>
        <textarea value={value.alt ?? ""} rows={2} maxLength={1500} onChange={(e) => onChange({ ...value, alt: e.target.value })} className={area} />
      </FieldLabel>
    </div>
  );
}

const CHARTS: [Figure["chart"], string][] = [["table", "Table"], ["bar", "Bar chart"], ["line", "Line chart"], ["pie", "Pie chart"], ["process", "Steps of a process"]];
const EXAMPLE: Record<Figure["chart"], string> = {
  table: "Year | Samarkand | Bukhara\n2015 | 210 | 180\n2025 | 540 | 390",
  bar: "Year | Samarkand | Bukhara\n2015 | 210 | 180\n2025 | 540 | 390",
  line: "Year | Samarkand | Bukhara\n2015 | 210 | 180\n2025 | 540 | 390",
  pie: "Fuel | 2015 | 2025\nGas | 70 | 55\nCoal | 20 | 15\nSun and wind | 10 | 30",
  process: "Step | What happens\n1 | The leaves are picked by hand\n2 | They are dried in the sun for two days",
};

/** The fields of a table, chart or process, with what the student will see. */
export function FigureFields({ value: f, onChange }: { value: FigureDraft; onChange: (patch: Partial<FigureDraft>) => void }) {
  const t = useT();
  const figure = figureOf(f), problem = figure ? figureProblem(figure) : null;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <FieldLabel label={t("Show as")}>
          <select value={f.chart} onChange={(e) => onChange({ chart: e.target.value as Figure["chart"] })} className={inputClass}>{CHARTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        </FieldLabel>
        <FieldLabel label={t("Title of the figures")}><input value={f.title} maxLength={200} onChange={(e) => onChange({ title: e.target.value })} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Unit")}><input value={f.unit} maxLength={60} onChange={(e) => onChange({ unit: e.target.value })} className={inputClass} /></FieldLabel>
      </div>
      <FieldLabel label={t(f.chart === "process" ? "Steps" : "Table")} hint={t("One row per line, cells split by | or pasted from a spreadsheet. The first line is the column names.")}>
        <textarea value={f.table} rows={6} maxLength={6000} onChange={(e) => onChange({ table: e.target.value })} placeholder={EXAMPLE[f.chart]} className={`${area} font-mono text-[12.5px]`} />
      </FieldLabel>
      {problem ? <p className="text-[12px] text-[#9A5B1E]">{t(problem)}</p> : figure && <TaskFigure figure={figure} t={t} />}
    </>
  );
}

/** A picture and a figure for a question or a shared list. */
export function MediaEditor({ image, figure, onChange }: { image?: Picture; figure?: FigureDraft; onChange: (patch: { image?: Picture; figure?: FigureDraft }) => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-start gap-2">
      <PictureField value={image} onChange={(p) => onChange({ image: p })} />
      {!figure ? <button type="button" className={plain} onClick={() => onChange({ figure: blankFigure() })}><Table2 className="h-4 w-4" /> {t("Add a table or chart")}</button> : (
        <div className="w-full space-y-3 rounded-[12px] border border-border/70 bg-white/40 p-3">
          <div className="flex items-center justify-between"><p className="text-[12.5px] font-medium">{t("Table, chart or steps")}</p><RemoveButton label={t("Remove the table or chart")} onClick={() => onChange({ figure: undefined })} /></div>
          <FigureFields value={figure} onChange={(patch) => onChange({ figure: { ...figure, ...patch } })} />
        </div>
      )}
    </div>
  );
}

/** What is wrong with a figure being written, if anything (an empty one is simply left out). */
export const mediaProblem = (x: { figure?: FigureDraft } | undefined) => { const f = figureOf(x?.figure); return f && figureProblem(f) ? "has a table or chart that is not finished" : null; };

/** Pictures shown with the text, and PDF or Word files the student opens. */
export function FilesField({ files, onChange }: { files: HomeworkFile[]; onChange: (update: (now: HomeworkFile[]) => HomeworkFile[]) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <div>
        <p className="text-[13px] font-medium">{t("Files for students")}</p>
        <p className="text-[12px] text-muted-foreground">{t("Pictures are shown with the text; PDF and Word files open from the homework. Only the students it is set for can open them.")}</p>
      </div>
      {files.map((f) => (
        <div key={f.path} className="flex items-start gap-2 rounded-[12px] border border-border/70 bg-white/40 p-3">
          {isPicture(f.path) ? <div className="min-w-0 flex-1 [&_img]:max-h-[200px]"><SignedImage picture={f} /></div>
            : <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]"><FileText className="h-4 w-4 shrink-0" /> <span className="truncate">{f.name}</span></span>}
          <RemoveButton label={t("Remove {name}", { name: f.name })} onClick={() => { dropFile(f.path); onChange((now) => now.filter((x) => x.path !== f.path)); }} />
        </div>
      ))}
      {files.length < MAX_FILES && <FileButton kinds={["picture", "document"]} label="Add a file" icon={<Upload className="h-4 w-4" />} onFile={(f) => onChange((now) => [...now, f])} />}
    </div>
  );
}

/** The teacher's own recording: no AI, no cost. */
export function OwnAudio({ path, onChange }: { path?: string; onChange: (path: string | undefined) => void }) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-[12px] border border-border/70 bg-[#FCF8F4] p-4">
      <div>
        <p className="text-[13.5px] font-medium">{t("Your own recording")}</p>
        <p className="text-[12px] text-muted-foreground">{t("MP3, M4A or WAV, up to 50 MB. The script is optional; students see it only together with the right answers.")}</p>
      </div>
      {path && <div className="flex items-center gap-2"><SignedAudio key={path} bucket={AUDIO_BUCKET} path={path} /><RemoveButton label={t("Remove the recording")} onClick={() => { dropFile(path, AUDIO_BUCKET); onChange(undefined); }} /></div>}
      <FileButton kinds={["audio"]} label={path ? "Use another recording" : "Upload a recording"} icon={<Upload className="h-4 w-4" />} className={buttonSecondary}
        onFile={(f) => { if (path) dropFile(path, AUDIO_BUCKET); onChange(f.path); }} />
    </div>
  );
}
