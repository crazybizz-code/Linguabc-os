import { PRACTICE_OPEN } from "@/lib/portal/practice";
import { Suspense, type ReactNode } from "react";
import { I18nProvider } from "@/i18n/client";
import { PortalShell } from "@/components/portal/shell";
import { PORTAL_NAV } from "@/lib/portal/nav";
import { getPortalContext, type PortalKind } from "@/lib/portal/context";
import { loadNotes } from "@/lib/notifications";
import { NotificationBell } from "@/components/workspace/notification-bell";
import { RoleSwitcher } from "@/components/workspace/role-switcher";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { ChatUnreadProvider } from "@/components/chat/unread";
import { unreadCount } from "@/lib/chat";
import { switchWorkspace } from "@/lib/auth/switch";
import { markParentNotificationsRead, markStudentNotificationsRead, parentNotifications, studentNotifications } from "./notifications";

export async function PortalLayout({ kind, children }: { kind: PortalKind; children: ReactNode }) {
  const ctx = await getPortalContext(kind);
  const [inbox, unread] = await Promise.all([loadNotes(ctx.supabase, ctx.workspace.centerId), unreadCount(ctx.supabase)]);
  const bell = kind === "parent"
    ? <NotificationBell initial={inbox} audience="parent" load={parentNotifications} markAll={markParentNotificationsRead} compact />
    : <NotificationBell initial={inbox} audience="student" load={studentNotifications} markAll={markStudentNotificationsRead} compact />;
  const roles = ctx.workspaces.map((w) => ({ membershipId: w.membershipId, label: ctx.t(ROLE_LABEL[w.role]), centre: w.centerName }));
  const header = roles.length > 1
    ? <span className="flex items-center gap-2"><RoleSwitcher current={ctx.workspace.membershipId} options={roles} onSwitch={switchWorkspace} />{bell}</span>
    : bell;
  return (
    <I18nProvider locale={ctx.locale}>
      <ChatUnreadProvider key={ctx.workspace.membershipId} initial={unread} audience={kind}>
      <Suspense>
        <PortalShell title={kind === "parent" ? "Jamy for parents" : "Jamy"} centerName={ctx.workspace.centerName}
          base={kind === "parent" ? "/parent" : "/student"} nav={{ items: PORTAL_NAV[kind].items.filter((i) => PRACTICE_OPEN || i.key !== "practice"), tabs: PORTAL_NAV[kind].tabs.filter((k) => PRACTICE_OPEN || k !== "practice") }} bell={header}>
          {children}
        </PortalShell>
      </Suspense>
      </ChatUnreadProvider>
    </I18nProvider>
  );
}
