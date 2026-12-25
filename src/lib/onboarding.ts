/** The onboarding checklist: what onboarding_status (0087) answers, and where each step is done. */
export type OnboardingKey = "branch" | "room" | "course" | "staff" | "group" | "students" | "telegram" | "attendance";
export type OnboardingStatus = Record<OnboardingKey, boolean> & { dismissed: boolean };
type Step = { key: OnboardingKey; label: string; href: string };

export const ONBOARDING_STEPS: Step[] = [
  { key: "branch", label: "Add your first branch", href: "/branches" },
  { key: "room", label: "Add a room", href: "/branches" },
  { key: "course", label: "Create a course", href: "/groups?tab=courses" },
  { key: "staff", label: "Invite your staff", href: "/staff" },
  { key: "group", label: "Create a group with its weekly schedule", href: "/groups" },
  { key: "students", label: "Add students, or import them from a file", href: "/students/import" },
  { key: "telegram", label: "Connect a parent's Telegram", href: "/parents" },
  { key: "attendance", label: "Mark the first attendance", href: "/attendance" },
];
