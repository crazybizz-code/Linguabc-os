import { PRACTICE_OPEN } from "@/lib/portal/practice";
import { Suspense, type ReactNode } from "react";
import { I18nProvider } from "@/i18n/client";
import { PortalShell } from "@/components/portal/shell";
import { getPortalContext, type PortalKind } from "@/lib/portal/context";
import { loadNotes } from "@/lib/notifications";
import { NotificationBell } from "@/components/workspace/notification-bell";
import { RoleSwitcher } from "@/components/workspace/role-switcher";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { ChatUnreadProvider } from "@/components/chat/unread";
import { unreadCount } from "@/lib/chat";
import { switchWorkspace } from "@/lib/auth/switch";
import { markParentNotificationsRead, markStudentNotificationsRead, parentNotifications, studentNotifications } from "./notifications";

const NAV: Record<PortalKind, { key: string; href: string; label: string }[]> = {
  parent: [
    { key: "home", href: "/parent", label: "Home" },
    { key: "chat", href: "/parent/chat", label: "Chat" },
    { key: "homework", href: "/parent/homework", label: "Homework" },
    { key: "attendance", href: "/parent/attendance", label: "Attendance" },
    { key: "progress", href: "/parent/progress", label: "Results" },
    { key: "payments", href: "/parent/payments", label: "Payments" },
    { key: "notifications", href: "/parent/notifications", label: "Notifications" },
    { key: "profile", href: "/parent/profile", label: "Profile" },
  ],
  student: [
    { key: "home", href: "/student", label: "Home" },
    { key: "chat", href: "/student/chat", label: "Chat" },
    { key: "plan", href: "/student/plan", label: "My plan" },
    { key: "homework", href: "/student/homework", label: "Homework" },
    { key: "materials", href: "/student/materials", label: "Materials" },
    { key: "practice", href: "/student/practice", label: "Practice" },
    { key: "mocks", href: "/student/mocks", label: "Mocks" },
    { key: "progress", href: "/student/progress", label: "Progress" },
    { key: "coins", href: "/student/coins", label: "Coins" },
    { key: "schedule", href: "/student/schedule", label: "Schedule" },
    { key: "payments", href: "/student/payments", label: "Payments" },
    { key: "profile", href: "/student/profile", label: "Profile" },
  ],
};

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
          base={kind === "parent" ? "/parent" : "/student"} items={NAV[kind].filter((i) => PRACTICE_OPEN || i.key !== "practice")} bell={header}>
          {children}
        </PortalShell>
      </Suspense>
      </ChatUnreadProvider>
    </I18nProvider>
  );
}
