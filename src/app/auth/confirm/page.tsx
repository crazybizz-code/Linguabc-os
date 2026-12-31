import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { FormError, SubmitButton } from "@/components/auth/fields";
import { linkFailed, readEmailLink } from "@/lib/auth/email-links";
import { openEmailLink } from "./actions";

// the address holds a one-time token: it goes to no other site
export const metadata = { title: "Open your link", referrer: "no-referrer", robots: { index: false } };

/**
 * Target of the links in our branded auth emails (supabase/email-templates).
 * It works in any browser, unlike Supabase's default link, which opens only in
 * the browser that asked for it: on a phone the mail app often uses another one.
 * Opening the page uses nothing up, because mail programs open links by
 * themselves to check them. The button does.
 */
export default async function EmailLinkPage({ searchParams }: PageProps<"/auth/confirm">) {
  const params = await searchParams;
  const link = readEmailLink((name) => params[name]);
  if (!link) redirect(linkFailed(params.type === "recovery"));
  const recovery = link.type === "recovery";
  return (
    <AuthShell
      title={recovery ? "Reset your password" : "Confirm your email"}
      subtitle={recovery ? "Continue to choose a new password." : "One more step to finish."}
    >
      <FormError message={params.again ? "Something went wrong. Try again." : undefined} />
      <form action={openEmailLink}>
        {Object.entries(link).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <SubmitButton pending="One moment…">Continue</SubmitButton>
      </form>
    </AuthShell>
  );
}
