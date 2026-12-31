import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { translator } from "@/i18n";
import { portals } from "@/i18n/parts/portals";
import { isPortal, langOf, portalLogin, PORTALS } from "@/lib/auth/portals";
import { NOTICES } from "@/lib/auth/notices";
import { ForgotForm } from "./forgot-form";

export const metadata = { title: "Reset password" };

/** ?from=<portal>&lang= when somebody comes from a portal's login page; from /login it is in English, as before. */
export default async function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  const { from, lang: l, expired } = await searchParams;
  const portal = isPortal(from) ? from : null, lang = langOf(l, portal ? "uz" : "en"), t = translator(lang);
  return (
    <AuthShell
      lang={lang}
      brand={portal ? PORTALS[portal].name : undefined}
      title={t("Reset password")}
      subtitle={t("We'll send you a link to reset it")}
      footer={
        <Link href={portal ? portalLogin(portal, lang) : "/login"} className="inline-flex items-center gap-1 font-medium text-[#12392B] hover:underline">
          <ArrowLeft className="h-3 w-3" /> {t("Back to log in")}
        </Link>
      }
    >
      <ForgotForm notice={expired ? NOTICES.deadResetLink : undefined} labels={lang === "en" ? {} : Object.fromEntries(Object.keys(portals).map((k) => [k, t(k)]))} />
    </AuthShell>
  );
}
