import Link from "next/link";
import { PenLine } from "lucide-react";
import { buttonPrimary, Card } from "@/components/ui/primitives";
import { audioConfigured } from "@/lib/ai/voice";
import type { Studio } from "./materials";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;
type Feature = "generate" | "extract" | "audio";

const WHY: Record<string, string> = {
  no_plan: "Your centre has no AI plan yet. Ask Jamy to add one.",
  plan_expired: "Your centre's AI plan has ended. Ask Jamy to renew it.",
  not_in_plan: "This AI feature is not in your centre's plan. Ask Jamy to add it.",
};

/**
 * Why this centre may not use an AI feature, or null. For what the page
 * shows only: the database refuses the request itself (claim_ai_request).
 */
export async function aiBlocked(supabase: Client, centerId: string): Promise<Record<Feature, string | null>> {
  const { data } = await supabase.rpc("ai_access", { p_center: centerId });
  const a = (data ?? {}) as Record<string, string | null>;
  const why = (f: Feature) => (a[f] ? WHY[a[f]] ?? WHY.not_in_plan : null);
  return { generate: why("generate"), extract: why("extract"), audio: why("audio") };
}

/** For the editors: where files go, and whether a recording can be generated. */
export async function studioOf(supabase: Client, centerId: string, blocked?: Record<Feature, string | null>): Promise<Studio> {
  const ready = audioConfigured("centre") && !(blocked ?? await aiBlocked(supabase, centerId)).audio;
  return { centerId, noVoice: ready ? null : "Your centre has no AI voices, so use your own recording. Without one, students read the script instead." };
}

export function AiBlocked({ why, t }: { why: string; t: (k: string) => string }) {
  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <p className="text-[14px] font-medium">{t(why)}</p>
      <p className="text-[12.5px] text-muted-foreground">{t("You can still write the assignment yourself or choose from the Jamy Library.")}</p>
      <Link href="/homework/new/write" className={buttonPrimary}><PenLine className="h-4 w-4" /> {t("Write it yourself")}</Link>
    </Card>
  );
}
