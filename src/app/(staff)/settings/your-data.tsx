import { Download, FileSpreadsheet } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { DATASETS, DATASET_TITLES } from "@/lib/export/datasets";

/** Downloads (owner and admin) and the plain facts about where centre data lives. */
export function YourData({ owner, t }: { owner: boolean; t: (s: string) => string }) {
  const facts = [
    [t("Where it is stored"), t("In a Supabase database in Frankfurt, Germany (EU). The app runs on Vercel, also in Frankfurt.")],
    [t("How it is protected"), t("Every connection is encrypted (HTTPS) and the database is encrypted on disk. Each centre's data is separated inside the database, and each role sees only what the table above shows. Payme keys are stored encrypted.")],
    [t("Who owns it"), t("Your centre does. You can download it at any time, as often as you like.")],
    [t("If you leave"), t("The owner downloads the full copy below. On request we then delete the centre and everything in it.")],
  ];
  return (
    <Card className="p-5 xl:col-span-2">
      <h2 className="text-[15px] font-semibold">{t("Your data")}</h2>
      <dl className="mt-3 grid gap-x-6 gap-y-3 text-[12.5px] md:grid-cols-2">
        {facts.map(([k, v]) => (
          <div key={k}><dt className="font-medium">{k}</dt><dd className="mt-0.5 text-muted-foreground">{v}</dd></div>
        ))}
      </dl>
      <h3 className="mt-5 text-[13px] font-semibold">{t("Download as Excel")}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {DATASETS.map((d) => (
          <a key={d} href={`/api/export/${d}`} download
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[12.5px] hover:bg-muted">
            <FileSpreadsheet className="size-3.5" />{t(DATASET_TITLES[d])}
          </a>
        ))}
      </div>
      {owner && (
        <a href="/api/export/all" download
          className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-[12.5px] font-medium text-primary-foreground hover:opacity-90">
          <Download className="size-3.5" />{t("Download everything (one Excel file)")}
        </a>
      )}
    </Card>
  );
}
