"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ArrowRight, Lock, Mail } from "lucide-react";
import { Field, FormError, SubmitButton } from "@/components/auth/fields";
import type { Lang, PortalKey } from "@/lib/auth/portals";
import { signIn } from "../actions";
import { keepOnError } from "@/lib/forms";

/** The one login form. A portal adds its key (where to go, never what is allowed) and its language. */
export function LoginForm({ next, portal, lang = "en", labels = {} }: { next: string; portal?: PortalKey; lang?: Lang; labels?: Record<string, string> }) {
  const t = (s: string) => labels[s] ?? s;
  const [state, action] = useActionState(signIn, undefined);
  return (
    <>
      <FormError message={state?.error && t(state.error)} />
      <form action={action} onReset={keepOnError(state)} className="space-y-3.5">
        <input type="hidden" name="next" value={next} />
        {portal && <><input type="hidden" name="portal" value={portal} /><input type="hidden" name="lang" value={lang} /></>}
        <Field
          label={t(portal === "business" || portal === "academic" ? "Email or phone" : "Login, phone or email")}
          name="identifier"
          icon={Mail}
          autoFocus
          autoComplete="username"
          placeholder={portal === "learn" ? "jamy-xxxxxx / +998 90 000 00 00" : portal ? "you@centre.uz / +998 90 000 00 00" : "you@centre.uz or +998 90 000 00 00"}
          required
        />
        <Field
          label={t("Password")}
          name="password"
          type="password"
          icon={Lock}
          autoComplete="current-password"
          placeholder="••••••••"
          required
          action={
            <Link href={portal ? `/forgot-password?from=${portal}&lang=${lang}` : "/forgot-password"} className="text-[11px] text-[#12392B] hover:underline">
              {t("Forgot?")}
            </Link>
          }
        />
        <SubmitButton pending={t("Signing in…")}>
          {t("Log in")} <ArrowRight className="h-4 w-4" strokeWidth={2} />
        </SubmitButton>
      </form>
      <p className="mt-4 border-t border-border/60 pt-3 text-center text-[10.5px] leading-relaxed text-muted-foreground">
        {portal ? t("Your role is set by your centre, not by the portal.") : <>Roles are assigned by your centre. You can&apos;t choose one here — you&apos;ll land in the workspace your account is linked to.</>}
      </p>
    </>
  );
}
