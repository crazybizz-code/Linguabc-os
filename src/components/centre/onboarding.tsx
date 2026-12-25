import Link from "next/link";
import { Check } from "lucide-react";
import type { StaffContext } from "@/lib/auth/current";
import { Card, cn } from "@/components/ui/primitives";
import { ONBOARDING_STEPS, type OnboardingStatus } from "@/lib/onboarding";
import { dismissOnboarding } from "./actions";

/** First steps of a new centre, from its own data. Gone when all are done, or when the owner or an admin hides it. */
export async function Onboarding({ ctx }: { ctx: StaffContext }) {
  const { supabase, workspace, t } = ctx;
  const { data } = await supabase.rpc("onboarding_status", { p_center: workspace.centerId });
  const s = data as OnboardingStatus | null;
  if (!s || s.dismissed) return null;
  const done = ONBOARDING_STEPS.filter((x) => s[x.key]).length;
  if (done === ONBOARDING_STEPS.length) return null;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{t("Set up {name}", { name: workspace.centerName })}</h2>
        <div className="flex items-baseline gap-4 text-[12px] text-muted-foreground">
          <span>{t("{a} of {b} done", { a: done, b: ONBOARDING_STEPS.length })}</span>
          <form action={dismissOnboarding}><button className="underline underline-offset-2 hover:text-[#17211D]">{t("Hide this list")}</button></form>
        </div>
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {ONBOARDING_STEPS.map((x, i) => (
          <li key={x.key}>
            <Link href={x.href} className={cn("flex h-full items-start gap-2.5 rounded-[12px] border p-3 text-[12.5px] transition-colors",
              s[x.key] ? "border-[#CFE0CB] bg-[#EEF4EB] text-[#3F6B4A]" : "border-border/70 bg-white/60 text-[#17211D] hover:border-[#12392B]/30")}>
              <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold",
                s[x.key] ? "bg-[#3F6B4A] text-white" : "bg-[#EFE6DF] text-[#3B4A42]")}>
                {s[x.key] ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
              </span>
              {t(x.label)}
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
