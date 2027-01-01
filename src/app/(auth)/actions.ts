"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimPhone, finishOnboarding, getWorkspaces } from "@/lib/auth/workspace";
import { afterPortalLogin, isPortal, langOf, loginFromCookie, PORTAL_COOKIE, portalCookie, portalLogin } from "@/lib/auth/portals";
import { ACTIVE_MEMBERSHIP_COOKIE } from "@/lib/auth/access";
import { inviteProblem, NOTICES } from "@/lib/auth/notices";
import { fullPhone, storedForms } from "@/lib/auth/phone";
import { BUSY, isBusy, isWeak, LATER, patiently, WEAK } from "@/lib/auth/busy";
import { guarded, remember, TRIES } from "@/lib/auth/guard";
import { FIRST_PASSWORD, hasOurLogin, type LoginState } from "@/lib/auth/first-password";
import { asLogin, loginEmail, ownMailbox, passwordProblem } from "@/lib/auth/logins";
import { scramble } from "@/lib/auth/student-logins";
import { siteUrl } from "@/lib/supabase/config";

export type FormState = { error?: string; sent?: string; gone?: true; other?: true } | undefined;
export type RecoverState = { error?: string; done?: boolean; code?: string; phone?: string } | undefined;

const callbackUrl = (next = "/") => `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`;

/** Only allow same-site relative redirects. */

const BAD_PHONE = "Check the phone number: a digit is missing or there is one too many. Example: +998 90 123 45 67.";

/** Sign-in address of an account made with a phone only. It is never mailed. */
const phoneOnlyEmail = (phone: string) => `p${phone.replace(/\D/g, "")}@phone.linguabc.xyz`;

const INVALID_LOGIN = "Invalid email/phone or password.";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/** The account that signs in with this number, server-side only. */
async function accountOfPhone(admin: Admin, typed: string): Promise<{ id: string; phone: string } | null> {
  for (const phone of storedForms(typed)) {
    const { data } = await admin.from("profiles").select("id").eq("phone", phone).maybeSingle();
    if (data) return { id: data.id, phone };
  }
  return null;
}

const DAY = 86_400_000;

/**
 * Does this number belong to an account? A sign-up whose email was not confirmed
 * within a day, and which has no role anywhere, gives the number back (sign-ups
 * before pending_phone took it at once). That account keeps its email and
 * password; a confirmed one, or one with a role, never loses its number.
 */
async function phoneTaken(admin: Admin, typed: string): Promise<boolean> {
  const holder = await accountOfPhone(admin, typed);
  if (!holder) return false;
  const { data } = await admin.auth.admin.getUserById(holder.id);
  const user = data?.user;
  if (!user || user.email_confirmed_at || user.phone_confirmed_at) return true;
  if (Date.now() - Math.max(Date.parse(user.created_at), Date.parse(user.confirmation_sent_at ?? user.created_at)) < DAY) return true;
  const { count, error } = await admin.from("memberships").select("id", { count: "exact", head: true }).eq("user_id", holder.id);
  if (error || count !== 0) return true;
  const { error: kept } = await admin.from("profiles").update({ phone: null }).eq("id", holder.id).eq("phone", holder.phone);
  return Boolean(kept);
}

/** Resolve a phone number to the account email, server-side only. */
async function emailForPhone(phone: string): Promise<string | null> {
  const admin = createAdminClient();
  const profile = admin && await accountOfPhone(admin, phone);
  if (!admin || !profile) return null;
  const { data } = await admin.auth.admin.getUserById(profile.id);
  return data.user?.email ?? null;
}

// ------------------------------------------------------------------ log in
export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const identifier = String(form.get("identifier") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));
  if (!identifier || !password) return { error: INVALID_LOGIN };

  const login = asLogin(identifier);
  const email = identifier.includes("@") ? identifier.toLowerCase() : login ? loginEmail(login) : await emailForPhone(identifier);
  // Same message whether the phone is unknown or the password is wrong,
  // so the form cannot be used to find out who has an account.
  if (!email) {
    const counted = await guarded(fullPhone(identifier) ?? identifier, async () => ({ error: { status: 400 } }));
    return { error: counted === "tries" ? TRIES : INVALID_LOGIN };
  }

  const supabase = await createClient();
  const answer = await guarded(email, () => supabase.auth.signInWithPassword({ email, password }));
  if (answer === "tries") return { error: TRIES };
  const { data, error } = answer;
  if (error || !data.user) {
    if (isBusy(error)) return { error: BUSY };
    if (error?.message?.toLowerCase().includes("email not confirmed")) {
      return { error: "Please confirm your email first — check your inbox for the link." };
    }
    return { error: login ? "Wrong login or password." : INVALID_LOGIN };
  }
  // a temporary password (0113) opens only the page where the student chooses their own
  if (hasOurLogin(data.user)) {
    const { data: state } = await supabase.rpc("my_login_state");
    const temporary = state as LoginState | null;
    if (temporary?.must_change && temporary.expired) {
      await supabase.auth.signOut({ scope: "local" });
      return { error: "This temporary password has run out. Ask your centre for a new one." };
    }
    if (temporary?.must_change) {
      (await cookies()).set(PORTAL_COOKIE, portalCookie("learn", langOf(form.get("lang"))), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
      redirect(FIRST_PASSWORD);
    }
  }

  const problem = await finishOnboarding(supabase, data.user);
  const portal = form.get("portal"), cookieStore = await cookies();
  if (!isPortal(portal)) {
    cookieStore.delete(PORTAL_COOKIE);
    redirect(problem ? `/?notice=${encodeURIComponent(problem)}` : next);
  }
  // Through a portal (src/lib/auth/portals.ts): the same sign-in, then the
  // memberships in the database say whether one of them belongs here.
  const lang = langOf(form.get("lang"));
  const keep = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 } as const;
  cookieStore.set(PORTAL_COOKIE, portalCookie(portal, lang), keep);
  if (problem) redirect(`/?notice=${encodeURIComponent(problem)}`);
  // with two-step sign-in on, the database shows nothing until the code is entered: the portal page goes on from there
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal1" && aal.nextLevel === "aal2") redirect(`/mfa?next=${encodeURIComponent(portalLogin(portal, lang, next))}`);
  const go = afterPortalLogin(await getWorkspaces(supabase, data.user.id), cookieStore.get(ACTIVE_MEMBERSHIP_COOKIE)?.value, portal, lang, next);
  // a preference among their own memberships; every request checks it again
  if (go.activate) cookieStore.set(ACTIVE_MEMBERSHIP_COOKIE, go.activate, keep);
  redirect(go.to);
}

// ---------------------------------------------------------- register centre
const RegisterSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name."),
    center: z.string().trim().min(2, "Enter your centre's name.").max(120),
    phone: z
      .string()
      .trim()
      .refine((v) => fullPhone(v) !== null, BAD_PHONE),
    email: z.string().trim().toLowerCase().email("Enter a valid email address.").refine(ownMailbox, "Enter a valid email address."),
    password: z.string().min(8, "Use at least 8 characters for your password."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "Passwords do not match.", path: ["confirm"] });

export async function registerCenter(_: FormState, form: FormData): Promise<FormState> {
  const parsed = RegisterSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const admin = createAdminClient();
  if (admin) {
    if (await phoneTaken(admin, v.phone)) return { error: "This phone number is already linked to an account. Log in instead." };
  }

  const supabase = await createClient();
  const { data, error } = await patiently(() => supabase.auth.signUp({
    email: v.email,
    password: v.password,
    options: {
      emailRedirectTo: callbackUrl("/"),
      data: { full_name: v.name, pending_phone: fullPhone(v.phone)!, pending_center: v.center },
    },
  }));
  if (error) return { error: isBusy(error) ? LATER : isWeak(error) ? WEAK : error.message };

  // Email confirmation switched off in Supabase → we already have a session.
  if (data.session && data.user) {
    const problem = await finishOnboarding(supabase, data.user);
    redirect(problem ? `/?notice=${encodeURIComponent(problem)}` : "/");
  }
  return { sent: v.email };
}

// ------------------------------------------------------- join by invitation
const JoinSchema = z
  .object({
    code: z.string().trim().min(12),
    full_name: z.string().trim().min(2, "Enter your full name."),
    phone: z.string().trim().refine((v) => fullPhone(v) !== null, BAD_PHONE),
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email address or leave it empty.").refine(ownMailbox, "Enter a valid email address or leave it empty.")]),
    password: z.string().min(8, "Use at least 8 characters for your password."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "Passwords do not match.", path: ["confirm"] });

/**
 * The account and the invitation are made in two systems, so they can't share a
 * transaction: when the invitation is refused, the account made for it a moment
 * ago goes too. Otherwise it would keep the phone number, and the person could
 * not join with it again. An account that did get its role is never touched
 * (the answer can be lost after the database has said yes).
 */
async function undoAccount(admin: Admin, userId: string): Promise<boolean> {
  const { count, error } = await admin.from("memberships").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) { console.error("join: account left without a role", error.message); return true; }
  if (count !== 0) return false;
  const { error: kept } = await admin.auth.admin.deleteUser(userId);
  if (kept) console.error("join: account left without a role", kept.message);
  return true;
}

export async function joinWithInvite(_: FormState, form: FormData): Promise<FormState> {
  const parsed = JoinSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: preview, error: unread } = await supabase.rpc("invite_preview", { p_code: v.code });
  if (unread) return { error: "Something went wrong. Try again." };
  if (!preview?.length) return { error: NOTICES.badInvite, gone: true };

  // The phone is how most students and parents sign in, so it must be theirs alone.
  const phone = fullPhone(v.phone)!;
  const admin = createAdminClient();
  if (admin) {
    if (await phoneTaken(admin, v.phone)) return { error: "This phone number already has an account. Log in with it, then open the invitation link again." };
  }
  const meta = { full_name: v.full_name, invite_code: v.code.toUpperCase() };

  // No email: the account is created confirmed on the server (the invitation
  // is the proof), under an address that is never mailed, and the person
  // signs in with phone and password.
  if (!v.email) {
    if (!admin) return { error: "Joining without an email isn't available yet. Enter your email, or ask your centre." };
    const { data: made, error: createError } = await admin.auth.admin.createUser({
      email: phoneOnlyEmail(phone), password: v.password, email_confirm: true, user_metadata: { ...meta, phone },
    });
    if (createError) {
      if (isWeak(createError)) return { error: WEAK };
      return { error: /already|registered|exists/i.test(createError.message) ? "This phone number already has an account. Log in with it, then open the invitation link again." : "We couldn't create your account. Try again." };
    }
    // two people with one number at the same moment: the database gave it to the other one
    if ((await accountOfPhone(admin, phone))?.id !== made.user.id && await undoAccount(admin, made.user.id)) {
      return { error: "This phone number already has an account. Log in with it, then open the invitation link again." };
    }
    const { data: signedIn, error: signInError } = await patiently(() => supabase.auth.signInWithPassword({ email: phoneOnlyEmail(phone), password: v.password }));
    if (signInError || !signedIn.user) return { error: "Your account was created. Log in with your phone number and password." };
    const { error: refused } = await supabase.rpc("accept_invite", { p_code: meta.invite_code });
    if (refused && await undoAccount(admin, made.user.id)) {
      await supabase.auth.signOut({ scope: "local" });
      return inviteProblem(refused.message);
    }
    await supabase.auth.updateUser({ data: { invite_code: null } });
    redirect("/");
  }

  const { data, error } = await patiently(() => supabase.auth.signUp({
    email: v.email,
    password: v.password,
    options: { emailRedirectTo: callbackUrl("/"), data: { ...meta, pending_phone: phone } },
  }));
  if (error) return { error: isBusy(error) ? LATER : isWeak(error) ? WEAK : error.message };

  if (data.session && data.user) {
    const problem = await finishOnboarding(supabase, data.user);
    redirect(problem ? `/?notice=${encodeURIComponent(problem)}` : "/");
  }
  return { sent: v.email };
}

/** Someone who already has an account redeems a new invitation. */
export async function acceptInviteSignedIn(_: FormState, form: FormData): Promise<FormState> {
  const code = String(form.get("code") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_invite", { p_code: code });
  if (error) return inviteProblem(error.message);
  // signed up by email with an invitation that ran out: the number is theirs now
  const { data: { user } } = await supabase.auth.getUser();
  if (user?.user_metadata?.pending_phone) {
    const phone = await claimPhone(supabase, user);
    if (phone.done) await supabase.auth.updateUser({ data: { pending_phone: null } });
    if (phone.notice) redirect(`/?notice=${encodeURIComponent(phone.notice)}`);
  }
  redirect("/");
}

// ---------------------------------------------------------- password reset
export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) return { error: "Enter a valid email address." };
  if (!ownMailbox(email)) return { sent: email };   // nobody can receive it
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callbackUrl("/reset-password") });
  if (error) console.error("password reset email", error.code ?? error.status);
  // Always the same answer, whether or not the email has an account.
  return { sent: email };
}

export async function updatePassword(_: FormState, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  if (password !== confirm) return { error: "Passwords do not match." };
  const supabase = await createClient();
  const { data, error } = await patiently(() => supabase.auth.updateUser({ password }));
  if (isBusy(error)) return { error: LATER };
  // the session is still good after these two: another password will do
  if (error?.code === "same_password") return { error: "Choose a password you haven't used here before: this is the current one." };
  if (isWeak(error)) return { error: WEAK };
  if (error) return { error: "Your reset link has expired. Request a new one." };
  if (data.user?.email) await remember(data.user.email);
  redirect("/");
}

/**
 * The student's own password in place of the temporary one (0113). The
 * database gives the right to set it to one request at a time and opens the
 * account when it is done; every other device is signed out.
 */
export async function chooseFirstPassword(_: FormState, form: FormData): Promise<FormState> {
  const supabase = await createClient(), admin = createAdminClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/learn/login");
  const { data: state } = await supabase.rpc("my_login_state");
  const mine = state as LoginState | null;
  if (!mine?.must_change) redirect("/");
  if (mine.expired) return { error: "This temporary password has run out. Ask your centre for a new one." };
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password, String(form.get("confirm") ?? ""), mine.login);
  if (problem) return { error: problem };
  if (!admin) return { error: "This isn't available right now. Ask your centre." };

  const { data: key, error: unclaimed } = await admin.rpc("start_first_password", { p_user: user.id });
  if (unclaimed || !key) return { error: "Something went wrong. Wait a minute and try again." };
  // as the student, not with the server's key: Supabase Auth then refuses the temporary password itself
  const { error: refused } = await patiently(() => supabase.auth.updateUser({ password }));
  const { data: claims } = await supabase.auth.getClaims();
  const finish = () => admin.rpc("finish_first_password", { p_user: user.id, p_key: key, p_done: !refused, p_keep: claims?.claims.session_id });
  let finished = await finish();
  if (finished.error) finished = await finish();
  if (refused) {
    if (isBusy(refused)) return { error: LATER };
    return { error: refused.code === "same_password" ? "This is the temporary password. Choose another one." : refused.code === "weak_password" ? "This password is too easy to guess. Choose another one." : "We couldn't save this password. Try another one." };
  }
  if (!finished.data) {   // the owner made another temporary password at this moment: that one counts
    await scramble(admin, user.id);
    await supabase.auth.signOut({ scope: "local" });
    return { error: "Something went wrong. Ask your centre for a new temporary password." };
  }
  redirect("/");
}

/**
 * A student without an email sets a new password with the link sent to their
 * own Telegram (startPasswordReset). The database checks the code and the phone
 * number and says whose password it is; Supabase Auth sets it. Every session
 * of that login ends, with the access tokens already given out (0097).
 */
export async function recoverWithCode(_: RecoverState, form: FormData): Promise<RecoverState> {
  const code = String(form.get("code") ?? "").trim(), phone = String(form.get("phone") ?? "").trim(), password = String(form.get("password") ?? "");
  const again = (error: string) => ({ error, code, phone });
  // looked at first: a slip here must not use up the link
  if (password.length < 8) return again("Use at least 8 characters for your password.");
  if (password !== String(form.get("confirm") ?? "")) return again("Passwords do not match.");
  const admin = createAdminClient();
  if (!admin) return again("This isn't available right now. Ask your centre.");

  // the form in which an account holds this number; the database still decides whether it is the right one
  const { data, error } = await admin.rpc("claim_password_reset", { p_code: code, p_phone: asLogin(phone) ?? (await accountOfPhone(admin, phone))?.phone ?? phone });
  if (error) { console.error("recover: claim", error.message); return again("Something went wrong. Try again."); }
  const claim = data?.[0];
  // one answer for a wrong code, an old one and a wrong phone number
  if (!claim) return again("This link and login don't work together. Check the login or phone number, or ask your centre to send a new link.");

  const { data: saved, error: refused } = await admin.auth.admin.updateUserById(claim.user_id, { password });
  const finish = () => admin.rpc("finish_password_reset", { p_reset: claim.reset_id, p_done: !refused });
  let { error: unfinished } = await finish();
  if (unfinished) ({ error: unfinished } = await finish());   // it ends the sessions and tells the family: worth a second try
  if (unfinished) console.error("recover: finish", unfinished.message);
  if (refused) return again(isWeak(refused) ? WEAK : "We couldn't save this password. Try another one.");
  if (saved.user?.email) await remember(saved.user.email);   // the link proved who it is: somebody else's wrong guesses don't keep them out now
  return { done: true };
}

/**
 * Signs out this device only: the session of this browser or installed app
 * ends at once, others stay (a phone app must survive signing out of a
 * computer). "Sign out on all devices" in the profile ends every one.
 * Back to the login page they came through; "Use another account" on a portal page names it.
 */
export async function signOut(form?: FormData) {
  const supabase = await createClient();
  // "Use another account" on an invitation comes back to it
  const invitation = String(form?.get("invitation") ?? "");
  await supabase.auth.signOut({ scope: form?.get("everywhere") === "1" ? "global" : "local" });
  // forget the chosen workspace (role switcher), so the next person starts fresh
  
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_MEMBERSHIP_COOKIE);
  // The login page notifies other open tabs without sharing session data.
  cookieStore.set("jamy_signout_notice", "1", {
    path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60,
  });
  if (/^[0-9A-F]{12,64}$/.test(invitation)) redirect(`/join?code=${invitation}`);
  const portal = form?.get("portal");
  redirect(isPortal(portal) ? portalLogin(portal, langOf(form?.get("lang"))) : loginFromCookie(cookieStore.get(PORTAL_COOKIE)?.value));
}
