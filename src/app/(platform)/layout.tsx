import Link from "next/link";
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";
import { getPlatformContext } from "@/lib/auth/platform";
import { getWorkspaces, homePath } from "@/lib/auth/workspace";
import { I18nProvider } from "@/i18n/client";
import { LanguageSwitch } from "@/components/workspace/language-switch";
import { signOut } from "../(auth)/actions";
import { setPlatformLocale } from "./actions";
import { PlatformNav } from "./platform-nav";

/**
 * The Jamy platform area: its own shell, separate from every centre's
 * workspace (role separation P1). Only platform admins get past
 * getPlatformContext (404 for everyone else); no centre membership is needed.
 */
export default async function PlatformLayout({ children }: LayoutProps<"/">) {
  const { supabase, userId, locale, t, name } = await getPlatformContext();
  const workspaces = await getWorkspaces(supabase, userId);
  const back = workspaces[0];
  return (
    <I18nProvider locale={locale}>
      <div className="flex min-h-screen gap-6 bg-[#F1EEF5] p-4">
        <aside className="sticky top-4 hidden h-[calc(100vh-2rem)] w-[248px] shrink-0 flex-col rounded-[22px] bg-[#2A2340] px-3.5 py-5 text-[#F4F1FA] lg:flex print:!hidden">
          <div className="px-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-white/[0.12]"><ShieldCheck className="h-4 w-4" strokeWidth={1.8} /></div>
              <div className="leading-tight">
                <div className="text-[15px] font-semibold tracking-[-0.02em]">Jamy</div>
                <div className="text-[10px] tracking-[0.09em] text-[#A89FC4]">{t("PLATFORM")}</div>
              </div>
            </div>
            <span className="mt-3 inline-block rounded-full bg-white/[0.1] px-2.5 py-1 text-[10.5px] text-[#D9D3EA]">{t("Jamy platform admin")}</span>
          </div>
          <nav className="mt-4 flex-1 overflow-y-auto"><PlatformNav /></nav>
          <div className="border-t border-white/[0.1] pt-3 text-[12.5px] text-[#CFC8E2]">
            <p className="px-2">{name}</p>
            {back && <Link href={homePath(back.role)} className="mt-2 flex items-center gap-2 rounded-[11px] px-2 py-2 hover:bg-white/[0.07]">
              <ArrowLeft className="h-4 w-4" strokeWidth={1.8} /> {t("Back to {centre}", { centre: back.centerName })}</Link>}
          </div>
        </aside>
        <div className="min-w-0 flex-1 pb-10 lg:pr-2">
          <header className="flex items-center justify-between gap-3 py-1 print:hidden">
            <div className="flex items-center gap-2 rounded-[12px] border border-border/70 bg-white/70 px-3.5 py-2 text-[12.5px]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#5B4B8A]" />
              <span className="font-medium text-[#2A2340]">{t("Jamy platform")}</span>
              <span className="text-muted-foreground">· {t("all centres")}</span>
            </div>
            <div className="flex items-center gap-2">
              <LanguageSwitch locale={locale} onChange={setPlatformLocale} />
              <form action={signOut}>
                <button className="flex h-9 items-center gap-1.5 rounded-[10px] border border-border/80 bg-white/70 px-3 text-[12px] font-medium text-[#17211D] hover:bg-white">
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.9} /> {t("Sign out")}
                </button>
              </form>
            </div>
          </header>
          <div className="mt-3 print:hidden"><PlatformNav mobile /></div>
          <main className="mt-5">{children}</main>
        </div>
      </div>
    </I18nProvider>
  );
}
