import Link from "next/link";
import { getPlatformContext } from "@/lib/auth/platform";
import { Badge, Card, PageHeader, type Tone } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { EVENT_LABEL, MATERIAL_LABEL, materialLabels, SET_KINDS, STATUS_LABEL } from "@/lib/library/labels";
import { ImportForm } from "./import-form";
import { ReportList } from "./report";
import type { ReportLine } from "./actions";

export const metadata = { title: "Library import" };
export const maxDuration = 60;
const TONE: Record<string, Tone> = { draft: "amber", published: "green", hidden: "neutral" };
const FILTERS = [["", "All"], ["article", "Articles"], ["podcast", "Podcasts"], ["reading_test", "Reading tests"], ["listening_test", "Listening tests"], ...SET_KINDS.map((k) => [k, MATERIAL_LABEL[k]] as const)] as const;

/** Bulk import of Jamy's own content (0094). Jamy admins only; everything arrives as a draft. */
export default async function LibraryImportPage({ searchParams }: PageProps<"/platform/library">) {
  const { kind } = await searchParams;
  const { supabase, locale, t } = await getPlatformContext();
  const [{ data: imports }, { data: batches }, { data: events }] = await Promise.all([
    supabase.from("library_imports").select("external_id, material, revision, imported_at, reviewed_at, library_items(title, status), library_tests(title, status, course), library_sets(title, status, course, level)").order("external_id").limit(1000),
    supabase.from("library_import_batches").select("*").order("created_at", { ascending: false }).limit(15),
    supabase.from("library_events").select("id, at, action, title, external_id, note").order("at", { ascending: false }).limit(30),
  ]);
  const when = (d: string) => new Date(d).toLocaleString(intlLocale(locale), { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const all = (imports ?? []).map((x) => ({ ...x, about: x.library_items ?? x.library_tests ?? x.library_sets }));
  const shown = FILTERS.some(([k]) => k && k === kind) ? all.filter((x) => x.material === kind) : all;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Jamy platform")} title={t("Library import")}
        description={t("Bring in articles, podcasts, tests and sets from files, review them, publish them.")} />
      <ImportForm />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <h2 className="text-[15px] font-semibold">{t("Imported items")}</h2>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map(([k, label]) => (
              <Link key={k} href={k ? `/platform/library?kind=${k}` : "/platform/library"}
                className={`rounded-full border px-3 py-1 text-[12px] hover:bg-white ${(kind ?? "") === k ? "border-[#12392B] font-medium" : "border-border/80"}`}>
                {t(label)} · {k ? all.filter((x) => x.material === k).length : all.length}
              </Link>
            ))}
          </div>
        </div>
        <div className="divide-y divide-border/60">
          {shown.length === 0 && <p className="p-6 text-[13px] text-muted-foreground">{t("Nothing imported yet.")}</p>}
          {shown.map((x) => (
            <Link key={x.external_id} href={`/platform/library/${x.external_id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-white/60">
              <div>
                <p className="text-[14px] font-medium">{x.about?.title}</p>
                <p className="text-[12px] text-muted-foreground">{x.external_id} · {materialLabels(x.material, (x.library_tests ?? x.library_sets)?.course).map((l) => t(l)).join(" · ")} · {t("revision {n}", { n: x.revision })} · {when(x.imported_at)}</p>
              </div>
              <span className="flex gap-2">
                {x.about?.status !== "published" && <Badge tone={x.reviewed_at ? "blue" : "amber"}>{t(x.reviewed_at ? "Reviewed" : "To review")}</Badge>}
                {x.about && <Badge tone={TONE[x.about.status]}>{t(STATUS_LABEL[x.about.status])}</Badge>}
              </span>
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="h-fit">
          <h2 className="border-b border-border/60 px-5 py-4 text-[15px] font-semibold">{t("Last imports and checks")}</h2>
          <div className="divide-y divide-border/60">
            {(batches ?? []).length === 0 && <p className="p-5 text-[13px] text-muted-foreground">{t("Nothing imported yet.")}</p>}
            {(batches ?? []).map((b) => (
              <details key={b.id} className="px-5 py-3 text-[13px]">
                <summary className="cursor-pointer">
                  <span className="font-medium">{t(b.outcome === "imported" ? "Imported" : b.outcome === "checked" ? "Checked, nothing saved" : "Refused, nothing saved")}</span>
                  <span className="text-muted-foreground"> · {when(b.created_at)} · {t("{a} new, {b} corrected, {c} already there, {d} refused", { a: b.created, b: b.updated, c: b.unchanged, d: b.refused })}</span>
                </summary>
                <div className="mt-3"><ReportList lines={(b.report ?? []) as unknown as ReportLine[]} t={t} /></div>
              </details>
            ))}
          </div>
        </Card>
        <Card className="h-fit">
          <h2 className="border-b border-border/60 px-5 py-4 text-[15px] font-semibold">{t("What happened in the library")}</h2>
          <ul className="divide-y divide-border/60">
            {(events ?? []).map((e) => (
              <li key={e.id} className="px-5 py-2.5 text-[12.5px]"><span className="font-medium">{t(EVENT_LABEL[e.action] ?? e.action)}</span> · {e.title} <span className="text-muted-foreground">· {when(e.at)}{e.note ? ` · ${e.note}` : ""}</span></li>
            ))}
            {(events ?? []).length === 0 && <li className="p-5 text-[13px] text-muted-foreground">{t("Nothing yet.")}</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
