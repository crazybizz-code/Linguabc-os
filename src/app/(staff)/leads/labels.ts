import type { Tone } from "@/components/ui/primitives";

// English labels are i18n keys; uz.ts and ru.ts translate them.
export const SOURCES = [
  { value: "instagram", label: "Instagram" },
  { value: "telegram", label: "Telegram" },
  { value: "referral", label: "Referral" },
  { value: "walk_in", label: "Walk-in" },
  { value: "website", label: "Website" },
  { value: "other", label: "Other" },
] as const;

export const LOST_REASONS = [
  { value: "price", label: "Price" },
  { value: "schedule", label: "Schedule didn't fit" },
  { value: "chose_competitor", label: "Chose another centre" },
  { value: "no_answer", label: "Stopped answering" },
  { value: "not_ready", label: "Not ready yet" },
  { value: "other", label: "Other" },
] as const;

export const STAGE_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  trial_booked: "Trial booked",
  trial_attended: "Trial attended",
  enrolled: "Enrolled",
  lost: "Lost",
};

export const STAGE_TONE: Record<string, Tone> = {
  new: "blue",
  contacted: "neutral",
  trial_booked: "amber",
  trial_attended: "amber",
  enrolled: "green",
  lost: "red",
};

export const OPEN_STAGES = ["new", "contacted", "trial_booked", "trial_attended"] as const;

export const sourceLabel = (v: string | null | undefined) => SOURCES.find((s) => s.value === v)?.label ?? "Other";
export const lostLabel = (v: string | null | undefined) => LOST_REASONS.find((r) => r.value === v)?.label ?? "Other";
