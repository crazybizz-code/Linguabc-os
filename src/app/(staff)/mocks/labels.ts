import type { Tone } from "@/components/ui/primitives";

export const MOCK_TONE: Record<string, Tone> = { scheduled: "blue", in_progress: "amber", completed: "green", cancelled: "neutral" };
export const MOCK_LABEL: Record<string, string> = { scheduled: "Upcoming", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };

/** Kinds of incident an invigilator records (migration 0079, mock_incidents.kind). */
export const INCIDENT_LABEL: Record<string, string> = {
  late_arrival: "Arrived late",
  left_early: "Left early",
  technical: "Technical problem",
  misconduct: "Misconduct",
  other: "Other",
};
