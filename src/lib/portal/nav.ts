/**
 * The menu of the student and the parent portal. Pure data, so
 * tests/ts/mobile-nav.test.mjs can check that the phone's bar and its More
 * sheet together reach every page. `tabs` are the four in the bar.
 */
export type PortalItem = { key: string; href: string; label: string };
export const PORTAL_NAV: Record<"student" | "parent", { items: PortalItem[]; tabs: string[] }> = {
  parent: {
    items: [
      { key: "home", href: "/parent", label: "Home" },
      { key: "chat", href: "/parent/chat", label: "Chat" },
      { key: "homework", href: "/parent/homework", label: "Homework" },
      { key: "attendance", href: "/parent/attendance", label: "Attendance" },
      { key: "progress", href: "/parent/progress", label: "Results" },
      { key: "payments", href: "/parent/payments", label: "Payments" },
      { key: "notifications", href: "/parent/notifications", label: "Notifications" },
      { key: "profile", href: "/parent/profile", label: "Profile" },
    ],
    tabs: ["home", "homework", "progress", "chat"],
  },
  student: {
    items: [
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
    tabs: ["home", "homework", "mocks", "chat"],
  },
};
