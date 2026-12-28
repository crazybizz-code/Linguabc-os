import Link from "next/link";
import { ArrowRight, Briefcase, GraduationCap, Presentation, Sparkles } from "lucide-react";
import { LanguageLinks } from "@/components/auth/language-links";
import { PORTAL_COPY } from "@/components/auth/portal-copy";
import { translator } from "@/i18n";
import { langOf, portalLogin, PORTAL_KEYS, PORTALS } from "@/lib/auth/portals";
import { safeNext } from "@/lib/safe-next";

export const metadata = { title: "Sign in" };

const ICON = { business: Briefcase, academic: Presentation, learn: GraduationCap };

/** The website's "Log in": which of the three login pages. Choosing one gives no rights. */
export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const sp = await searchParams;
  const lang = langOf(sp.lang), next = safeNext(sp.next), t = translator(lang);
  return (
    <div lang={lang} className="flex min-h-screen flex-col bg-[#F5ECE8] text-[#17211D]">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href={lang === "uz" ? "/" : `/?lang=${lang}`} className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#12392B]"><Sparkles className="h-4 w-4 text-[#E8DCCB]" strokeWidth={1.8} /></span>
          <span className="text-[17px] font-semibold tracking-[-0.02em]">Jamy</span>
        </Link>
        <LanguageLinks path="/signin" lang={lang} next={next} label={t("Language")} />
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-5 pb-16 pt-6 sm:px-8">
        <div className="sm:text-center">
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] sm:text-[34px]">{t("Choose your portal")}</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{t("One Jamy account works everywhere. Pick the door that fits what you do.")}</p>
        </div>
        <ul className="mt-8 grid gap-3 md:grid-cols-3 md:gap-4">
          {PORTAL_KEYS.map((key) => {
            const Icon = ICON[key], copy = PORTAL_COPY[key];
            return (
              <li key={key}>
                <Link href={portalLogin(key, lang, next)}
                  className="group flex h-full items-center gap-4 rounded-[18px] border border-border/70 bg-[#FCF8F4] p-5 shadow-[0_1px_2px_rgba(23,33,29,0.03),0_18px_40px_-28px_rgba(23,33,29,0.28)] transition hover:border-[#12392B]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12392B]/40 md:flex-col md:items-start md:p-6">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#12392B]"><Icon className="h-5 w-5 text-[#E8DCCB]" strokeWidth={1.7} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold tracking-[-0.02em]">{PORTALS[key].name}</span>
                    <span className="mt-0.5 block text-[12.5px] font-medium text-[#3F6B4A]">{t(copy.who)}</span>
                    <span className="mt-1.5 hidden text-[12.5px] leading-relaxed text-muted-foreground md:block">{t(copy.text)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-[#12392B]">
                    <span className="hidden md:inline">{t("Log in")}</span><ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-6 text-[11.5px] text-muted-foreground sm:text-center">{t("Your role is set by your centre, not by the portal.")}</p>
      </main>
    </div>
  );
}
