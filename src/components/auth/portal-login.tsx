import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BarChart3 } from "lucide-react";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { signOut } from "@/app/(auth)/actions";
import { AuthShell } from "@/components/auth/auth-shell";
import { LanguageLinks } from "@/components/auth/language-links";
import { PORTAL_COPY } from "@/components/auth/portal-copy";
import { SignOutNotice } from "@/components/auth/session-tabs";
import { translator, type T } from "@/i18n";
import { BUSY } from "@/lib/auth/busy";
import { TRIES } from "@/lib/auth/guard";
import { homePath, pickWorkspace } from "@/lib/auth/access";
import { preferredMembership, requireSecondStep } from "@/lib/auth/current";
import { isPlatformAdmin } from "@/lib/auth/platform";
import { langOf, portalLogin, PORTALS, portalOf, withParams, type Lang, type PortalKey } from "@/lib/auth/portals";
import { switchWorkspace } from "@/lib/auth/switch";
import { getWorkspaces, ROLE_LABEL, type Workspace } from "@/lib/auth/workspace";
import { safeNext } from "@/lib/safe-next";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type Props = { portal: PortalKey; searchParams: Promise<Record<string, string | string[] | undefined>> };
const LINK = "font-medium text-[#12392B] hover:underline";

/**
 * One of the three login pages (src/lib/auth/portals.ts). The same sign-in as
 * /login. Somebody already signed in goes on to their workspace, or is told
 * that none of their roles belongs here and gets the ones they do have.
 */
export async function PortalLogin({ portal, searchParams }: Props) {
  const sp = await searchParams;
  const lang = langOf(sp.lang), next = safeNext(sp.next), t = translator(lang);
  const { name } = PORTALS[portal], copy = PORTAL_COPY[portal];
  const mine = await signedIn(portal, lang, next);
  const here = mine?.all.filter((w) => PORTALS[portal].roles.includes(w.role)) ?? [];

  const title = !mine ? t(copy.title) : here.length ? t("You are signed in") : t("This account has no access here");
  const subtitle = !mine ? t(copy.text)
    : here.length ? t("You are working as {role} at {centre}. Choose the role to continue with.", { role: t(ROLE_LABEL[mine.active.role]), centre: mine.active.centerName })
    : t("{portal} is for {who}. Your login is correct, but your centre gave you another role.", { portal: name, who: t(copy.whoInText) });
  return (
    <AuthShell
      lang={lang}
      brand={name}
      eyebrow={t(copy.who)}
      title={title}
      subtitle={subtitle}
      top={<LanguageLinks path={`/${portal}/login`} lang={lang} next={next} label={t("Language")} />}
      aside={{ eyebrow: t(copy.who), title: t(copy.panel), text: t(copy.panelText), points: [] }}
      footer={
        <div className="space-y-2">
          {!mine && (portal === "business"
            ? <div>{t("New here?")} <Link href="/register" className={LINK}>{t("Start your learning center")}</Link></div>
            : <div>{t("Joined by invitation?")} <Link href="/join" className={LINK}>{t("Open your invitation link")}</Link></div>)}
          <div><Link href={withParams("/signin", lang, next)} className="text-[11.5px] underline-offset-2 hover:underline">{t("Other portals")}</Link></div>
        </div>
      }
    >
      <SignOutNotice />
      {mine
        ? <Workspaces list={here.length ? here : mine.all} platform={!here.length && mine.platform} t={t} portal={portal} lang={lang} />
        : <LoginForm next={next} portal={portal} lang={lang} labels={labelsFor(t)} />}
    </AuthShell>
  );
}

const labelsFor = (t: T) => Object.fromEntries(["Email or phone", "Login, phone or email", "Wrong login or password.", BUSY, TRIES, "This temporary password has run out. Ask your centre for a new one.", "Password", "Forgot?", "Log in", "Signing in…", "Your role is set by your centre, not by the portal.",
  "Invalid email/phone or password.", "Please confirm your email first — check your inbox for the link."].map((s) => [s, t(s)]));

/** Null: show the login form. Sends on whoever has nothing to decide here. */
async function signedIn(portal: PortalKey, lang: Lang, next: string): Promise<{ all: Workspace[]; active: Workspace; platform: boolean } | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;
  await requireSecondStep(supabase, portalLogin(portal, lang, next));
  const [all, preferred, platform] = await Promise.all([getWorkspaces(supabase, userId), preferredMembership(), isPlatformAdmin()]);
  const active = pickWorkspace(all, preferred);
  if (!active) {
    // the session has ended elsewhere (0097): log in again here
    if (!platform && (await supabase.auth.getUser()).error) return null;
    redirect("/");   // "/" sends a Jamy administrator on, and tells anybody else to open their invitation
  }
  if (PORTALS[portal].roles.includes(active.role)) redirect(next === "/" ? homePath(active.role) : next);
  return { all: await withCentreNames(all), active, platform };
}

/**
 * The database shows only the centre somebody works in now (0079), so the
 * names of their other centres are missing. Read here with the server's key,
 * for the ids of their own active memberships and nothing but the name.
 */
async function withCentreNames(all: Workspace[]): Promise<Workspace[]> {
  const ids = [...new Set(all.filter((w) => !w.centerName).map((w) => w.centerId))];
  const admin = ids.length ? createAdminClient() : null;
  if (!admin) return all;
  const { data } = await admin.from("centers").select("id, name").in("id", ids);
  const name = new Map(data?.map((c) => [c.id, c.name]));
  return all.map((w) => ({ ...w, centerName: w.centerName || (name.get(w.centerId) ?? "") }));
}

/** Their own memberships; switchWorkspace accepts no other. */
function Workspaces({ list, platform, t, portal, lang }: { list: Workspace[]; platform: boolean; t: T; portal: PortalKey; lang: Lang }) {
  const row = "flex min-h-14 w-full items-center gap-3 rounded-[12px] border border-border/80 bg-white/60 px-3.5 py-2.5 text-left transition-colors hover:border-[#12392B]/35 hover:bg-white";
  return (
    <div className="space-y-2.5">
      {list.map((w) => (
        <form key={w.membershipId} action={switchWorkspace.bind(null, w.membershipId)}>
          <button className={row}>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-[#17211D]">{t("Continue in {portal}", { portal: PORTALS[portalOf(w.role)].name })}</span>
              <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">{[t(ROLE_LABEL[w.role]), w.centerName].filter(Boolean).join(" · ")}</span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#12392B]" strokeWidth={2} />
          </button>
        </form>
      ))}
      {platform && (
        <Link href="/platform" className={row}>
          <BarChart3 className="h-4 w-4 shrink-0 text-[#12392B]" strokeWidth={1.8} />
          <span className="flex-1 text-[13px] font-medium text-[#17211D]">{t("Jamy platform")}</span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#12392B]" strokeWidth={2} />
        </Link>
      )}
      <form action={signOut} className="pt-1.5 text-center">
        <input type="hidden" name="portal" value={portal} />
        <input type="hidden" name="lang" value={lang} />
        <button className="min-h-9 text-[12px] font-medium text-[#12392B] hover:underline">{t("Use another account")}</button>
      </form>
    </div>
  );
}
