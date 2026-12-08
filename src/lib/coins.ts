// Coins (migration 0052). Shared by staff and portal pages, and by client forms.

export type CoinKind = "attendance" | "homework_on_time" | "homework_score" | "mock_completed" | "personal_best"
  | "manual" | "redemption" | "refund" | "reversal";

export const KIND_LABEL: Record<CoinKind, string> = {
  attendance: "Came to the lesson",
  homework_on_time: "Homework on time",
  homework_score: "Strong homework score",
  mock_completed: "Finished a mock",
  personal_best: "New personal best",
  manual: "From the teacher",
  redemption: "Prize",
  refund: "Prize request returned",
  reversal: "Correction",
};

export type CoinRules = {
  attendance: number; homework_on_time: number; homework_score: number; homework_score_min: number;
  mock_completed: number; personal_best: number; manual_weekly_cap: number; ranking: "group" | "off";
};

export const RULE_FIELDS: { key: Exclude<keyof CoinRules, "ranking">; label: string; hint?: string }[] = [
  { key: "attendance", label: "Came to the lesson (present, not late)" },
  { key: "homework_on_time", label: "Homework handed in by the deadline" },
  { key: "homework_score", label: "Homework scored at or above the bar" },
  { key: "homework_score_min", label: "The bar (%)" },
  { key: "mock_completed", label: "Finished a mock (when results are released)" },
  { key: "personal_best", label: "New personal best: a skill 0.5 band above the best so far", hint: "per skill" },
  { key: "manual_weekly_cap", label: "Most a teacher can give by hand in a week" },
];

export const DEFAULT_RULES: CoinRules = {
  attendance: 2, homework_on_time: 5, homework_score: 3, homework_score_min: 70,
  mock_completed: 10, personal_best: 20, manual_weekly_cap: 100, ranking: "group",
};

export function readRules(v: unknown): CoinRules {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = (k: keyof CoinRules) => (typeof o[k] === "number" ? (o[k] as number) : (DEFAULT_RULES[k] as number));
  return {
    attendance: n("attendance"), homework_on_time: n("homework_on_time"), homework_score: n("homework_score"),
    homework_score_min: n("homework_score_min"), mock_completed: n("mock_completed"), personal_best: n("personal_best"),
    manual_weekly_cap: n("manual_weekly_cap"), ranking: o.ranking === "off" ? "off" : "group",
  };
}
