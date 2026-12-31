import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "./login-form";
import { SignOutNotice } from "@/components/auth/session-tabs";
import { FormError } from "@/components/auth/fields";
import { NOTICES } from "@/lib/auth/notices";
import { withParams } from "@/lib/auth/portals";
import { safeNext } from "@/lib/safe-next";

export const metadata = { title: "Log in" };

/** The neutral door: every account, whatever its role, and every older link. The portals are at /signin. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, expired } = await searchParams;
  const nextPath = safeNext(next);
  return (
    <AuthShell
      title="Welcome back"
      subtitle="One account for owners, staff, students and parents. Your workspace is chosen for you."
      footer={
        <div className="space-y-1.5">
          <div>
            New here?{" "}
            <Link href="/register" className="font-medium text-[#12392B] hover:underline">
              Start your learning center
            </Link>
          </div>
          <div className="text-[11px] text-muted-foreground/80">
            Joined by invitation?{" "}
            <Link href="/join" className="underline-offset-2 hover:underline">
              Open your invitation link
            </Link>
          </div>
          <div className="text-[11px] text-muted-foreground/80">
            <Link href={withParams("/signin", "en", nextPath)} className="underline-offset-2 hover:underline">Choose your portal</Link>
          </div>
        </div>
      }
    >
      <SignOutNotice />
      <FormError message={expired ? NOTICES.deadLink : undefined} />
      <LoginForm next={nextPath} />
    </AuthShell>
  );
}
