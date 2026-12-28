import { redirect } from "next/navigation";
import { LogOut, Ticket } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaces, homePath } from "@/lib/auth/workspace";
import { preferredMembership, requireSecondStep } from "@/lib/auth/current";
import { pickWorkspace } from "@/lib/auth/access";
import { knownNotice } from "@/lib/auth/notices";
import { isPlatformAdmin } from "@/lib/auth/platform";
import { signOut } from "./(auth)/actions";
import { Landing, isLandingLang } from "@/components/landing/landing";

export const metadata = {
  title: { absolute: "Jamy · O‘quv markazi uchun tizim" },
  description: "O‘quvchilar, guruhlar, davomat, uy vazifalari, mock imtihonlar, to‘lovlar va oylik bitta tizimda. Ota-onalar uchun Telegram bot.",
};

/** Visitors see the landing page; signed-in people go to the workspace their role belongs to. */
export default async function Home({ searchParams }: PageProps<"/">) {
  const { notice: rawNotice, lang } = await searchParams;
  const notice = knownNotice(rawNotice);
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return <Landing lang={isLandingLang(lang) ? lang : "uz"} />;
  // before any data: with two-step sign-in on, the database shows nothing until the code is entered (0075)
  await requireSecondStep(supabase);

  const workspaces = await getWorkspaces(supabase, userId);
  const chosen = pickWorkspace(workspaces, await preferredMembership());
  if (chosen && !notice) redirect(homePath(chosen.role));
  // a Jamy admin who belongs to no centre goes straight to the platform area
  if (!chosen && !notice && (await isPlatformAdmin())) redirect("/platform");

  // a token whose session has ended (password changed, signed out elsewhere) shows no data (0097)
  const ended = !workspaces.length && !notice && Boolean((await supabase.auth.getUser()).error);
  if (ended) {
    return (
      <AuthShell title="Signed out" subtitle="This device was signed out, for example because the password was changed.">
        <form action={signOut}><button className="flex h-11 w-full items-center justify-center rounded-[11px] bg-[#12392B] text-[13px] font-medium text-[#FAF5EF] hover:bg-[#0D3024]">Log in again</button></form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={workspaces.length ? "Almost there" : "No workspace yet"}
      subtitle={
        notice
          ?? "Your account isn't linked to a centre yet. Open the invitation link your centre sent you."
      }
      footer={
        <form action={signOut}>
          <button className="inline-flex items-center gap-1.5 font-medium text-[#12392B] hover:underline">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </form>
      }
    >
      {workspaces.length ? (
        <a
          href={homePath(chosen!.role)}
          className="flex h-11 w-full items-center justify-center rounded-[11px] bg-[#12392B] text-[13px] font-medium text-[#FAF5EF] hover:bg-[#0D3024]"
        >
          Continue to {chosen!.centerName}
        </a>
      ) : (
        <div className="flex items-start gap-3 rounded-[12px] border border-border/70 bg-[#F5ECE8]/60 p-3.5 text-[12px] leading-relaxed text-muted-foreground">
          <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-[#8A5A26]" strokeWidth={1.8} />
          Centre owners create their centre at /register. Everyone else joins by invitation.
        </div>
      )}
    </AuthShell>
  );
}
