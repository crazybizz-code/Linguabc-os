import Link from "next/link";
import type { ReactNode } from "react";
import { Ticket } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { AcceptSignedIn, JoinForm } from "./join-form";

export const metadata = { title: "Accept your invitation" };

const backToLogin = (
  <Link href="/login" className="font-medium text-[#12392B] hover:underline">
    Back to log in
  </Link>
);

/** Has the signed-in account the invited role at that centre already? One account can have it once, so it can't join again. */
async function hasRole(userId: string, code: string): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;   // the database says so when they press Join
  const { data: invite } = await admin.from("memberships").select("center_id, role").eq("invite_code", code).maybeSingle();
  if (!invite) return false;
  const { count } = await admin.from("memberships").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("center_id", invite.center_id).eq("role", invite.role);
  return Boolean(count);
}

/** Whose account is signed in here: the email, or the phone of an account without one. */
function accountName(claims: { email?: string; user_metadata?: { phone?: string; full_name?: string } }): string {
  const email = claims.email ?? "";
  if (email && !email.endsWith("@phone.linguabc.xyz")) return email;
  return claims.user_metadata?.phone || claims.user_metadata?.full_name || "another account";
}

export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const { code: raw } = await searchParams;
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";

  if (!code) {
    return (
      <AuthShell
        title="Invitation needed"
        subtitle="Accounts are created by a learning centre — there is no public sign-up for staff, students or parents."
        footer={backToLogin}
      >
        <InviteNote>Open the invitation link your centre shared with you, or ask them to resend it.</InviteNote>
      </AuthShell>
    );
  }

  const supabase = await createClient();
  const [{ data: preview }, { data: claims }] = await Promise.all([
    supabase.rpc("invite_preview", { p_code: code }),
    supabase.auth.getClaims(),
  ]);
  const invite = preview?.[0];

  if (!invite) {
    return (
      <AuthShell
        title="Invitation not valid"
        subtitle="This link has already been used or was withdrawn by the centre."
        footer={backToLogin}
      >
        <InviteNote>Ask your centre to send you a new invitation.</InviteNote>
      </AuthShell>
    );
  }

  const subtitle = (
    <>
      <span className="font-medium text-[#17211D]">{invite.center_name}</span> invited you as{" "}
      <span className="font-medium text-[#17211D]">{ROLE_LABEL[invite.role]}</span>.{" "}
      {claims?.claims ? "Check the account below before you join." : "Create a password to open your account."}
    </>
  );

  return (
    <AuthShell
      eyebrow="Invitation"
      title="Accept your invitation"
      subtitle={subtitle}
      footer={
        claims?.claims ? undefined : (
          <span>
            Already have an account?{" "}
            <Link href={`/login?next=${encodeURIComponent(`/join?code=${code}`)}`} className="font-medium text-[#12392B] hover:underline">
              Log in
            </Link>
          </span>
        )
      }
    >
      <div className="mb-4 flex items-center justify-between rounded-[11px] border border-border/70 bg-[#F5ECE8]/70 px-3.5 py-2.5">
        <span className="text-[11px] uppercase tracking-[0.06em] text-muted-foreground">Invitation code</span>
        <span className="font-mono text-[12px] font-medium tracking-[0.08em] text-[#12392B]">{code}</span>
      </div>
      {claims?.claims ? (
        <AcceptSignedIn code={code} account={accountName(claims.claims)} invited={invite.full_name ?? ""} role={ROLE_LABEL[invite.role]} has={await hasRole(claims.claims.sub, code)} />
      ) : (
        <JoinForm code={code} defaultName={invite.full_name} defaultEmail={invite.email ?? ""} />
      )}
      <p className="mt-3 text-center text-[10.5px] leading-relaxed text-muted-foreground">
        Your role is assigned by the centre — you cannot choose or change it here.
      </p>
    </AuthShell>
  );
}

function InviteNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-[12px] border border-border/70 bg-[#F5ECE8]/60 p-3.5 text-[12px] leading-relaxed text-muted-foreground">
      <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-[#8A5A26]" strokeWidth={1.8} />
      {children}
    </div>
  );
}
