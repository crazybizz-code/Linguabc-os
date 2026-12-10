/** Reasons for a one-off credit (enum credit_reason, migration 0048), with English labels used as i18n keys. */
export const CREDIT_REASONS = [
  ["cancelled_lessons", "Lessons the centre cancelled"],
  ["promotion", "Promotion"],
  ["goodwill", "Goodwill"],
  ["correction", "Correction"],
  ["other", "Other"],
] as const;
