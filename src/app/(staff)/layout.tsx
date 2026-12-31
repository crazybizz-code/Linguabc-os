import { LogOut } from "lucide-react";
import { getStaffContext } from "@/lib/auth/current";
import { isPlatformAdmin } from "@/lib/auth/platform";
import { NotificationBell } from "@/components/workspace/notification-bell";
import { markNotificationsRead, myNotifications } from "./notifications";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { I18nProvider } from "@/i18n/client";
import { MobileNav, Sidebar } from "@/components/workspace/sidebar";
import { LanguageSwitch } from "@/components/workspace/language-switch";
import { RoleSwitcher } from "@/components/workspace/role-switcher";
import { switchWorkspace } from "@/lib/auth/switch";
import { ChatUnreadProvider } from "@/components/chat/unread";
import { unreadCount } from "@/lib/chat";
import { SubscriptionBanner } from "@/components/centre/subscription-banner";
import { signOut } from "../(auth)/actions";
import { setLocale } from "./actions";

export default async function StaffLayout({ children }: LayoutProps<"/">) {
  const { supabase, workspace, workspaces, locale, t } = await getStaffContext();
  const roleLabel = t(ROLE_LABEL[workspace.role]);
  const roles = workspaces.map((w) => ({ membershipId: w.membershipId, label: t(ROLE_LABEL[w.role]), centre: w.centerName }));
  const [platform, notes, centre, unread] = await Promise.all([isPlatformAdmin(), myNotifications(),
    supabase.from("centers").select("payroll_enabled").eq("id", workspace.centerId).maybeSingle(),
    workspace.role === "owner" ? 0 : unreadCount(supabase)]);
  const payroll = !!centre.data?.payroll_enabled;
  return (
    <I18nProvider locale={locale}>
      <ChatUnreadProvider key={workspace.membershipId} initial={unread} audience="staff">
      <div className="has-tabbar flex min-h-dvh gap-6 bg-[#F5ECE8] p-4">
        <Sidebar name={workspace.fullName} role={workspace.role} roleLabel={roleLabel} isPlatformAdmin={platform} payroll={payroll} />
        <div className="min-w-0 flex-1 pb-[calc(var(--tabbar)+1.5rem)] lg:pb-10 lg:pr-2">
          <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-1 print:hidden">
            <div className="flex min-w-0 max-w-full items-center gap-2 rounded-[12px] max-lg:min-w-[10rem] max-lg:flex-1 max-lg:basis-0 border border-border/70 bg-[#FCF8F4] px-3.5 py-2 text-[12.5px]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3F6B4A]" />
              <span className="truncate text-[#3B4A42]">{workspace.centerName}</span>
              <span className="text-muted-foreground">·</span>
              <span className="shrink-0 font-medium text-[#17211D]">{roleLabel}</span>
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <RoleSwitcher current={workspace.membershipId} options={roles} onSwitch={switchWorkspace} />
              <NotificationBell initial={notes} audience="staff" load={myNotifications} markAll={markNotificationsRead} />
              <div className="hidden lg:block"><LanguageSwitch locale={locale} onChange={setLocale} /></div>
              <form action={signOut} className="hidden lg:block">
                <button className="flex h-9 items-center gap-1.5 rounded-[10px] border border-border/80 bg-[#FCF8F4] px-3 text-[12px] font-medium text-[#17211D] hover:bg-white">
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.9} /> {t("Sign out")}
                </button>
              </form>
            </div>
          </header>
          <MobileNav name={workspace.fullName} role={workspace.role} roleLabel={roleLabel} isPlatformAdmin={platform} payroll={payroll}
            footer={<>
              <LanguageSwitch locale={locale} onChange={setLocale} />
              <form action={signOut}>
                <button className="flex h-11 items-center gap-2 rounded-[12px] border border-border/80 bg-[#FCF8F4] px-4 text-[13px] font-medium text-[#17211D]">
                  <LogOut className="h-4 w-4" strokeWidth={1.9} /> {t("Sign out")}
                </button>
              </form>
            </>} />
          {(workspace.role === "owner" || workspace.role === "admin") && <SubscriptionBanner supabase={supabase} center={workspace.centerId} role={workspace.role} t={t} />}
          <main className="mt-5">{children}</main>
        </div>
      </div>
      </ChatUnreadProvider>
    </I18nProvider>
  );
}
