import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { voiceOptions } from "@/lib/ai/voice";
import { WriteFlow } from "../drafting";

export const metadata = { title: "Write it yourself" };
// Audio generation can take a minute or two.
export const maxDuration = 300;

export default async function Page() {
  const { t } = await requireAccess("/homework/new/write");
  return (
    <div className="space-y-5">
      <Link href="/homework/new" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Create assignment")}</Link>
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{t("Write it yourself")}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{t("Type or paste your own text and questions. No AI is used.")}</p>
      </div>
      <WriteFlow voices={await voiceOptions("centre")} />
    </div>
  );
}
