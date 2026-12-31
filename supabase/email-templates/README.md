# Auth email templates

Paste into **Supabase → Authentication → Emails → Templates**.

| Template | Subject | File |
|---|---|---|
| Confirm signup | `Confirm your Jamy account` | `confirm-signup.html` |
| Reset password | `Reset your Jamy password` | `reset-password.html` |
| Change email address | `Confirm your new email` | `change-email.html` |

**Every Supabase project needs them, staging too.** Supabase's default emails
link to `{{ .ConfirmationURL }}`, which opens only in the browser that asked for
the email. On a phone the mail app often opens another one, and the person ends
on the login page. Our links work in any browser.

Links point to `{{ .SiteURL }}/auth/confirm` (`src/app/auth/confirm/page.tsx`).
`{{ .SiteURL }}` is the Site URL in Authentication → URL Configuration: set it to
that project's own address, with no slash at the end. Keep it on the domain the
emails are sent from, which keeps them out of spam.
