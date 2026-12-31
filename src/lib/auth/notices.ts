/**
 * What "/" may say after sign-in (?notice=). Only these sentences are shown:
 * anyone can write a link, and the page must not repeat a stranger's words.
 */
export const NOTICES = {
  noCentre: "We couldn't create your centre. Please try again or contact support.",
  askOwner: "An administrator can't take a teaching or academic role from an administrator's invitation. Ask the owner to invite you.",
  badInvite: "This invitation is no longer valid. Ask your centre to send a new one.",
  sameRole: "The account signed in on this device already has this role at this centre. The invitation is still good. If it is for somebody else, use another account.",
  signedOut: "You are signed out on this device. The invitation is still good. Continue with another account, or log in again.",
  deadResetLink: "This link didn't open: it was already used, has expired, or was opened in another browser. Your password has not changed. Send a new link and open the newest email.",
  deadLink: "This link didn't open: it was already used, has expired, or was opened in another browser. If you were confirming your email, try logging in: it may be confirmed already.",
  phoneTaken: "Your account is ready, but another account already has this phone number. Log in with your email.",
} as const;

/**
 * Why accept_invite refused. `gone`: this link will never work again, so there
 * is nothing left to press. `other`: the link is good, but not with the account
 * signed in here. Nothing else may be called "no longer valid": people then ask
 * for a new link, which meets the same refusal.
 */
export function inviteProblem(message: string): { error: string; gone?: true; other?: true } {
  if (/only the owner can give an administrator/i.test(message)) return { error: NOTICES.askOwner };
  if (/invalid or used invite code/i.test(message)) return { error: NOTICES.badInvite, gone: true };
  if (/memberships_one_role_per_user/.test(message)) return { error: NOTICES.sameRole, other: true };
  if (/sign in first/i.test(message)) return { error: NOTICES.signedOut, other: true };
  return { error: "Something went wrong. Try again." };
}

export const knownNotice = (v: unknown): string | null =>
  typeof v === "string" && (Object.values(NOTICES) as string[]).includes(v) ? v : null;
