/**
 * What "/" may say after sign-in (?notice=). Only these sentences are shown:
 * anyone can write a link, and the page must not repeat a stranger's words.
 */
export const NOTICES = {
  noCentre: "We couldn't create your centre. Please try again or contact support.",
  askOwner: "An administrator can't take a teaching or academic role from an administrator's invitation. Ask the owner to invite you.",
  badInvite: "This invitation is no longer valid. Ask your centre to send a new one.",
} as const;

export const knownNotice = (v: unknown): string | null =>
  typeof v === "string" && (Object.values(NOTICES) as string[]).includes(v) ? v : null;
