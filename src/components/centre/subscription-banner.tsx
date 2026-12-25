import Link from "next/link";
import type { createClient } from "@/lib/supabase/server";
import type { T } from "@/i18n";
import { cn } from "@/components/ui/primitives";
import { subscriptionNotice, type SubscriptionView } from "@/lib/subscription";

const TONE = {
  red: "border-[#E3B7AC] bg-[#FBEAE5] text-[#8A2F1B]",
  amber: "border-[#E8CDA6] bg-[#FBF1E0] text-[#7A4A12]",
  neutral: "border-border/70 bg-[#FCF8F4] text-[#3B4A42]",
};

/** Above every page, for the owner and admins: the subscription is ending or has ended, or this is a demo. */
export async function SubscriptionBanner({ supabase, center, role, t }: { supabase: Awaited<ReturnType<typeof createClient>>; center: string; role: string; t: T }) {
  const { data } = await supabase.rpc("subscription_view", { p_center: center });
  const view = data as SubscriptionView | null;
  const n = subscriptionNotice(view);
  if (!n) return null;
  return (
    <div role="status" className={cn("mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[12px] border px-4 py-2.5 text-[13px] print:hidden", TONE[n.tone])}>
      <span>{t(n.text, n.vars)}</span>
      {role === "owner" && !view?.demo && <Link href="/subscription" className="font-medium underline underline-offset-2">{t("Subscription")}</Link>}
      {role !== "owner" && n.tone !== "neutral" && <span className="font-medium">{t("The owner can renew it with Jamy.")}</span>}
    </div>
  );
}
