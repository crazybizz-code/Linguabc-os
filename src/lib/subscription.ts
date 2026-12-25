/** Shapes of the 0087 functions, and the notice an owner or admin sees. Pure: the tests read it too. */
export type SubState = "trial" | "active" | "grace" | "expired";

export type SubscriptionView = {
  demo: boolean; state: SubState | null; trial: boolean | null; period_start: string | null; period_end: string | null; grace_end: string | null;
  days_left: number | null; student_limit: number | null; students: number;
  /** Owner only. */
  plan?: { name: string; monthly_price: number; ai_plan: string | null } | null;
  payments?: { id: string; amount: number; months: number; paid_on: string; period_from: string | null; period_to: string | null; plan: string; correction: boolean }[];
};

export const STATE_LABEL: Record<SubState, string> = { trial: "Trial", active: "Active", grace: "Payment due", expired: "Ended" };
export const STATE_TONE = { trial: "neutral", active: "green", grace: "amber", expired: "red" } as const;

export type Notice = { tone: "red" | "amber" | "neutral"; text: string; vars?: Record<string, string | number> };

/** What to say above every page. Null: nothing (no subscription set, or far from its end). */
export function subscriptionNotice(v: Pick<SubscriptionView, "demo" | "state" | "period_end" | "grace_end" | "days_left"> | null): Notice | null {
  if (!v) return null;
  if (v.demo) return { tone: "neutral", text: "Demo workspace: all people and numbers here are fictional. No Telegram messages and no paid AI." };
  if (v.state === "expired") {
    return { tone: "red", text: "The subscription to Jamy ended on {date}. New students, groups and invitations wait until it is renewed. Everything else keeps working and no data is deleted.", vars: { date: v.period_end ?? "" } };
  }
  if (v.state === "grace") {
    return { tone: "amber", text: "The subscription to Jamy ended on {date}. Renew it by {until}: after that, new students, groups and invitations are paused.", vars: { date: v.period_end ?? "", until: v.grace_end ?? "" } };
  }
  if (v.state && v.days_left != null && v.days_left <= 7) {
    return { tone: "neutral", text: v.state === "trial" ? "The trial ends on {date}." : "The subscription to Jamy ends on {date}.", vars: { date: v.period_end ?? "" } };
  }
  return null;
}
