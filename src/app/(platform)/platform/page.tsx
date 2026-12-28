import Link from "next/link";
import { ArrowUpRight, Building2, Cpu, FileUp, Library, Mic } from "lucide-react";
import { getPlatformContext } from "@/lib/auth/platform";
import { Card, PageHeader } from "@/components/ui/primitives";
import { StorageCard, type Cleanup } from "./storage-card";

export const metadata = { title: "Jamy platform" };

/** Entry to the platform area: what Jamy runs for every centre. */
export default async function PlatformHome() {
  const { supabase, t } = await getPlatformContext();
  const [centres, tests, podcasts, plans, drafts, cleanup] = await Promise.all([
    supabase.rpc("platform_centers"),
    supabase.from("library_tests").select("id", { count: "exact", head: true }),
    supabase.from("library_items").select("id", { count: "exact", head: true }).eq("kind", "podcast"),
    supabase.from("ai_plans").select("code", { count: "exact", head: true }),
    supabase.from("library_imports").select("external_id", { count: "exact", head: true }).is("reviewed_at", null),
    supabase.rpc("platform_storage_cleanup"),
  ]);
  const cards = [
    { href: "/platform/centres", icon: Building2, title: t("Centres"), body: t("Subscriptions, payments received and demo workspaces."), n: (centres.data as { totals: { centers: number } } | null)?.totals.centers },
    { href: "/platform/tests", icon: Library, title: t("Jamy tests"), body: t("Full IELTS-style tests every centre can use."), n: tests.count },
    { href: "/platform/podcasts", icon: Mic, title: t("Jamy podcasts"), body: t("Listening practice published to all centres."), n: podcasts.count },
    { href: "/platform/library", icon: FileUp, title: t("Library import"), body: t("Bring in articles, podcasts and tests from files, review them, publish them."), n: drafts.count },
    { href: "/platform/ai", icon: Cpu, title: t("Jamy AI"), body: t("AI plans, each centre's plan and limits, model prices."), n: plans.count },
  ];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Jamy platform")} title={t("Platform")}
        description={t("Settings and content that apply to every centre. Centre data stays in each centre's own workspace.")} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.href} href={c.href}>
            <Card className="h-full p-5 transition-colors hover:border-[#5B4B8A]/40">
              <div className="flex items-center justify-between">
                <c.icon className="h-5 w-5 text-[#5B4B8A]" strokeWidth={1.8} />
                <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
              </div>
              <h2 className="mt-3 text-[15px] font-semibold">{c.title}{c.n != null ? <span className="ml-2 text-[12.5px] font-normal text-muted-foreground">{c.n}</span> : null}</h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">{c.body}</p>
            </Card>
          </Link>
        ))}
      </div>
      {cleanup.data && <StorageCard t={t} c={cleanup.data as unknown as Cleanup} />}
    </div>
  );
}
