import type { PortalKey } from "@/lib/auth/portals";

/** What each portal says (English keys, translated in src/i18n/parts/portals.ts). `panel` is the green side on wide screens. */
export const PORTAL_COPY: Record<PortalKey, { title: string; text: string; who: string; whoInText: string; panel: string; panelText: string }> = {
  business: { title: "Run your centre", text: "Students, groups, payments, staff and reports.", who: "Owners and administrators", whoInText: "owners and administrators",
    panel: "The whole centre in one place.", panelText: "Every student, lesson and payment is one record, so the numbers always agree." },
  academic: { title: "Lead the learning", text: "Lessons, attendance, homework, mocks and results.", who: "Academic managers and mentors", whoInText: "academic managers and mentors",
    panel: "Less paperwork, more teaching.", panelText: "Groups, marking and results are ready before the lesson starts." },
  learn: { title: "Follow your progress", text: "Homework, schedule, results and payments in one place.", who: "Students and parents", whoInText: "students and parents",
    panel: "Every lesson counts.", panelText: "Students see what to do next. Parents see how it is going." },
};
