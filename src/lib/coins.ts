// Coins (migration 0052). Shared by staff and portal pages, and by client forms.

export type CoinKind = "attendance" | "homework_on_time" | "homework_score" | "mock_completed" | "personal_best"
  | "streak" | "expiry" | "manual" | "redemption" | "refund" | "reversal";

export const KIND_LABEL: Record<CoinKind, string> = {
  attendance: "Came to the lesson",
  homework_on_time: "Homework on time",
  homework_score: "Strong homework score",
  mock_completed: "Finished a mock",
  personal_best: "New personal best",
  streak: "Study weeks in a row",
  expiry: "Expired (not spent in time)",
  manual: "From the teacher",
  redemption: "Prize",
  refund: "Prize request returned",
  reversal: "Correction",
};

export type CoinRules = {
  attendance: number; homework_on_time: number; homework_score: number; homework_score_min: number;
  mock_completed: number; personal_best: number; manual_weekly_cap: number; ranking: "group" | "off";
  streak_4: number; streak_8: number; streak_freezes: number; expiry_months: number; fee_prize_cap: number;
};

export const RULE_FIELDS: { key: Exclude<keyof CoinRules, "ranking">; label: string; hint?: string }[] = [
  { key: "attendance", label: "Came to the lesson (present, not late)" },
  { key: "homework_on_time", label: "Homework handed in by the deadline" },
  { key: "homework_score", label: "Homework scored at or above the bar" },
  { key: "homework_score_min", label: "The bar (%)" },
  { key: "mock_completed", label: "Finished a mock (when results are released)" },
  { key: "personal_best", label: "New personal best: a skill 0.5 band (Multilevel: 4 points) above the best so far", hint: "per skill" },
  { key: "streak_4", label: "4 study weeks in a row" },
  { key: "streak_8", label: "8 study weeks in a row, then every 4 more" },
  { key: "streak_freezes", label: "Free missed weeks a month (0 to 4)" },
  { key: "manual_weekly_cap", label: "Most a teacher can give by hand in a week" },
  { key: "expiry_months", label: "Coins expire after this many months unspent (0 = never)" },
  { key: "fee_prize_cap", label: "Most fee discount a student can take in a month (%)" },
];

export const DEFAULT_RULES: CoinRules = {
  attendance: 2, homework_on_time: 5, homework_score: 3, homework_score_min: 70,
  mock_completed: 10, personal_best: 20, manual_weekly_cap: 100, ranking: "group",
  streak_4: 15, streak_8: 30, streak_freezes: 2, expiry_months: 6, fee_prize_cap: 10,
};

export function readRules(v: unknown): CoinRules {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = (k: keyof CoinRules) => (typeof o[k] === "number" ? (o[k] as number) : (DEFAULT_RULES[k] as number));
  return {
    attendance: n("attendance"), homework_on_time: n("homework_on_time"), homework_score: n("homework_score"),
    homework_score_min: n("homework_score_min"), mock_completed: n("mock_completed"), personal_best: n("personal_best"),
    manual_weekly_cap: n("manual_weekly_cap"), ranking: o.ranking === "off" ? "off" : "group",
    streak_4: n("streak_4"), streak_8: n("streak_8"), streak_freezes: n("streak_freezes"),
    expiry_months: n("expiry_months"), fee_prize_cap: n("fee_prize_cap"),
  };
}

/** A closed week from student_streak (migration 0057). */
export type StudyWeek = { week: string; status: "study" | "frozen" | "missed"; streak: number;
  attended: number; lessons: number; hw_done: number; hw_due: number };
export type Streak = { streak: number; best: number; freezes_left: number; next_bonus_at: number; weeks: StudyWeek[] };

/** Upper bound of each rule field in the settings form. */
export function ruleMax(key: string): number {
  return ({ homework_score_min: 100, streak_freezes: 4, expiry_months: 24, fee_prize_cap: 50 } as Record<string, number>)[key] ?? 10000;
}

export function readStreak(v: unknown): Streak | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<Streak>;
  return { streak: o.streak ?? 0, best: o.best ?? 0, freezes_left: o.freezes_left ?? 0, next_bonus_at: o.next_bonus_at ?? 4,
           weeks: Array.isArray(o.weeks) ? o.weeks : [] };
}
