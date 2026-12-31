/**
 * The staff menu of each role (founder decision, role separation P1).
 * Pure data, so tests/ts/access.test.mjs can check that every link is a page
 * the role may open (ROUTE_ACCESS) and that no menu repeats a destination.
 * Icons are named here and drawn by components/workspace/sidebar.tsx.
 */
import { canOpen, type StaffRole } from "./access.ts";

export type NavIcon =
  | "overview" | "today" | "branches" | "groups" | "leads" | "students" | "schedule" | "attendance" | "homework"
  | "mocks" | "progress" | "analytics" | "academic" | "ai" | "payments" | "parents" | "announcements" | "reports"
  | "finance" | "payroll" | "coins" | "staff" | "mentors" | "notifications" | "library" | "podcast" | "platform" | "chat" | "subscription"
  | "help" | "settings" | "profile";
export type NavItem = { href: string; label: string; icon: NavIcon };
export type NavSection = { title: string; items: NavItem[] };

const I = {
  overview: { href: "/dashboard", label: "Overview", icon: "overview" },
  today: { href: "/today", label: "Today", icon: "today" },
  branches: { href: "/branches", label: "Branches", icon: "branches" },
  groups: { href: "/groups", label: "Groups", icon: "groups" },
  myGroups: { href: "/groups", label: "My groups", icon: "groups" },
  leads: { href: "/leads", label: "Leads", icon: "leads" },
  students: { href: "/students", label: "Students", icon: "students" },
  myStudents: { href: "/students", label: "My students", icon: "students" },
  schedule: { href: "/schedule", label: "Schedule", icon: "schedule" },
  attendance: { href: "/attendance", label: "Attendance", icon: "attendance" },
  homework: { href: "/homework", label: "Homework", icon: "homework" },
  mocks: { href: "/mocks", label: "Mocks", icon: "mocks" },
  progress: { href: "/progress", label: "Progress", icon: "progress" },
  analytics: { href: "/analytics", label: "Analytics", icon: "analytics" },
  academic: { href: "/academic", label: "Academic overview", icon: "academic" },
  ai: { href: "/ai-usage", label: "AI usage & plan", icon: "ai" },
  subscription: { href: "/subscription", label: "Subscription", icon: "subscription" },
  payments: { href: "/payments", label: "Payments", icon: "payments" },
  parents: { href: "/parents", label: "Parents", icon: "parents" },
  announcements: { href: "/announcements", label: "Announcements", icon: "announcements" },
  reports: { href: "/reports", label: "Reports", icon: "reports" },
  finance: { href: "/finance", label: "Finance", icon: "finance" },
  payroll: { href: "/payroll", label: "Payroll", icon: "payroll" },
  myPay: { href: "/payroll", label: "My pay", icon: "payroll" },
  coins: { href: "/coins", label: "Coins", icon: "coins" },
  staff: { href: "/staff", label: "Staff", icon: "staff" },
  mentors: { href: "/mentors", label: "Mentors", icon: "mentors" },
  notifications: { href: "/notifications", label: "Notifications", icon: "notifications" },
  chat: { href: "/chat", label: "Chat", icon: "chat" },
  // the bar at the bottom of a phone has room for one or two short words
  home: { href: "/dashboard", label: "Home", icon: "overview" },
  help: { href: "/help", label: "Help", icon: "help" },
  settings: { href: "/settings", label: "Settings", icon: "settings" },
  profile: { href: "/profile", label: "Profile", icon: "profile" },
} satisfies Record<string, NavItem>;

/**
 * - Owner: business, centre-wide analytics, finance, plan and AI budget.
 *   The day-to-day teaching pages are left to the academic manager and mentors;
 *   an owner who teaches switches to their mentor membership.
 * - Admin: operations, money, attendance; academic results read-only.
 * - Academic manager: academic quality, mentors, approvals, analytics.
 * - Mentor: their own groups, lessons, work to mark and students.
 * `mobile`: the four pages in the phone's bar; the rest is under More (mobileMenu).
 */
export const NAV: Record<StaffRole, { sections: NavSection[]; mobile: NavItem[] }> = {
  owner: {
    sections: [
      { title: "Business", items: [I.overview, I.finance, I.payments, I.payroll, I.reports, I.ai, I.subscription] },
      { title: "Centre", items: [I.branches, I.groups, I.leads, I.parents, I.announcements, I.staff] },
      { title: "Academic", items: [I.academic, I.mentors, I.coins] },
    ],
    mobile: [I.home, I.finance, I.payments, I.reports],
  },
  admin: {
    sections: [
      { title: "Today", items: [I.overview, I.schedule, I.attendance] },
      { title: "Manage", items: [I.leads, I.students, I.groups, I.coins, I.staff, I.parents, I.announcements] },
      { title: "Money & inbox", items: [I.payments, I.payroll, I.notifications, I.chat] },
      { title: "Academic results", items: [I.progress, I.analytics] },
    ],
    mobile: [I.home, I.leads, I.students, I.payments],
  },
  academic_manager: {
    sections: [
      { title: "Academic", items: [I.overview, I.groups, I.mentors, I.students] },
      { title: "Learning", items: [I.homework, I.mocks, I.progress, I.analytics, I.coins, I.announcements, I.chat, I.myPay] },
    ],
    mobile: [I.home, I.homework, I.mocks, I.chat],
  },
  mentor: {
    sections: [
      { title: "My teaching", items: [I.today, I.myGroups, I.myStudents, I.schedule] },
      { title: "Classwork", items: [I.attendance, I.homework, I.mocks, I.progress, I.coins, I.announcements, I.chat, I.myPay] },
    ],
    mobile: [I.today, I.groups, I.homework, I.chat],
  },
};

/** Jamy admins reach the separate platform area (/platform) from any workspace. */
export const PLATFORM_NAV: NavSection = {
  title: "Jamy",
  items: [{ href: "/platform", label: "Jamy platform", icon: "platform" }],
};

/** The menu for a role. Payroll is optional per centre; the owner always sees it, to switch it on. */
export function menuFor(role: string, platform: boolean, payroll: boolean) {
  const nav = NAV[(role in NAV ? role : "mentor") as StaffRole];
  const keep = (i: NavItem) => i.href !== "/payroll" || payroll || role === "owner";
  const sections = nav.sections.map((s) => ({ ...s, items: s.items.filter(keep) }));
  return { sections: platform ? [...sections, PLATFORM_NAV] : sections, mobile: nav.mobile.filter(keep) };
}

/** The phone's menu: a bar of four, and More with everything the desktop menu has, its foot included. */
export function mobileMenu(role: string, platform: boolean, payroll: boolean) {
  const { sections, mobile } = menuFor(role, platform, payroll);
  const account = [I.settings, I.profile, I.help].filter((i) => canOpen(role as StaffRole, i.href));
  return { tabs: mobile, sections: [...sections, { title: "Account", items: account }] };
}
