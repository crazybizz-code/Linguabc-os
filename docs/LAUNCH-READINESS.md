# Launch readiness plan

_Written 11 Dec 2026 after V1 went live; statuses updated the same evening. Decided by Firdavs: no online payments inside Jamy (cash and card are recorded by hand, as now)._

Each item says who does it, what "done" means, and roughly how long it takes. Items marked **Firdavs/Yodgor** need an account, a dashboard or a decision; Claude cannot do them. Everything else Claude builds on a branch, tests on the local stack, and merges after Firdavs says yes.

## Order

| # | Item | Who | Effort | Status |
|---|---|---|---|---|
| 1 | Excel exports: status words in Uzbek/Russian | Claude | 1 h | live 11 Dec (#52) |
| 2 | Remove the Payme leftovers | Claude | 2 h | live 11 Dec (#52, 0073) |
| 3 | Install on the phone (home-screen app) | Claude | half a day | live 11 Dec (#52) |
| 4 | Error alerts and uptime check, to Telegram | Claude + Yodgor (ALERT_CHAT_ID) | half a day | live 11 Dec (#52, 0074); error alerts start when ALERT_CHAT_ID is set in Vercel |
| 5 | Two-step sign-in enforced by the database | Claude | half a day | live 11 Dec (#53, 0075) |
| 6 | Help and support inside the app | Claude + Firdavs (support contact) | 1 day | live 11 Dec (#52); support account to choose (SUPPORT_TELEGRAM) |
| 7 | Terms of Service and Privacy Policy | Claude drafts, lawyer approves | draft 3 h | drafts in docs/legal, waiting for lawyer |
| 8 | Importing from other systems (.xls, ModMe) | Claude + a real ModMe export | 3-5 h | waiting for a ModMe export; .xls keeps the "save as .xlsx" message |
| 9 | Account emails (custom email sender) | Yodgor + domain DNS | 1 h | check first |
| 10 | Test copy of the database (staging) | Firdavs/Yodgor account, then Claude | 2-3 h | decision |
| 11 | Paid plans: Supabase Pro, Vercel Pro | Yodgor | 15 min | check first |

Items 9 and 11 can stop the service for real centres, so they are checked this week, in parallel with 1-5.

## 1. Excel status words
The exports (Settings, Your data) translate headers but leave values such as `active`, `overdue`, `cash`, `owner` in English.
- Map every status, method, role, kind and stage to its Uzbek and Russian word through the same dictionary as the pages.
- Done when: a downloaded file in Uzbek has no English status words (checked by reading the file back in a test).

## 2. Remove the Payme leftovers
The setup form is gone, but the database functions (`payme_settings`, `save_payme_settings`, `payme_enabled`, `payme_*`), the endpoint `/api/payme/[center]`, the payment-start page for parents and the bot's pay link are still in the code. An owner could still switch Payme on through a hand-made API call.
- New migration drops the Payme functions and tables (no centre has data in them; checked before dropping), with a rollback that restores them.
- Remove the endpoint, the parent/student pay pages, the Payme settings component, `PAYMENT_KEYS_SECRET` use and the bot pay link. Keep recording payments by hand.
- Done when: the endpoint is gone (404), the SQL suite and browser QA pass, and nothing in the UI mentions paying online except the "coming soon" card.

## 3. Install on the phone
Today `/manifest.webmanifest` redirects to the login page and there is no app icon, so phones cannot add Jamy as an app.
- Add `app/manifest.ts` (name Jamy, icons 192 and 512 px, maskable, theme colour, `display: standalone`, start at `/`), an `apple-touch-icon`, and let the sign-in proxy serve these files without a login.
- Done when: Chrome on Android offers "Install app", iPhone "Add to Home Screen" shows the Jamy icon, and the app opens on the right home page for each role.

## 4. Error alerts and uptime check
Nobody hears when a page breaks or the site is down.
- Errors: `instrumentation.ts` `onRequestError` sends a short Telegram message to an ops chat: page path, error digest, time. Never the error text, the request body or anything about a student, because error text can carry personal data. At most one message per path per 10 minutes.
- Uptime: a new `/api/health` route checks the database answers. A pg_cron job in Supabase (outside Vercel, so it still runs when the site is down) calls it every 5 minutes and, after two failures in a row, sends a Telegram message through Telegram's API, with the bot token and ops chat id kept in Vault.
- Needs from Yodgor: `ALERT_CHAT_ID` in Vercel. Claude adds the Vault entries.
- Done when: a forced test error and a forced health failure each reach the ops chat once.

## 5. Two-step sign-in enforced by the database
Someone who turned on two-step sign-in is asked for the code by the app, but the database does not check it, so a stolen password plus a hand-made API call could still read data.
- Every access rule goes through a few helpers (`app.has_role`, `app.is_member`, `app.my_membership`, `app.my_student_ids`, `app.is_mentor_of_*`, `app.can_see_*`). Add one check to them: if the user has a verified second factor, the session must be `aal2`. Users without two-step sign-in are unaffected.
- SQL tests: a user with a factor and an `aal1` session sees nothing and can do nothing; with `aal2` everything works; users without a factor are unchanged.
- Done when: the full SQL suite and browser QA pass, and the rollback restores the helpers.

## 6. Help and support
- A "Help" page for staff (and a short one for parents and students): how to start (branches, courses, groups, staff invites, importing students, Telegram links for parents), and answers to common questions, in Uzbek, Russian and English.
- A support contact on every page's menu: a Telegram account that answers in Uzbek and Russian. **Firdavs decides which account** (for example a new `@jamy_support`).
- Done when: an owner can find "how do I add a group" and the support contact from any page.

## 7. Terms of Service and Privacy Policy
- Claude drafts both in Uzbek, Russian and English: who Jamy is (the company), what data is kept and why, who sees it (the roles table), where it is stored (Frankfurt), how long, deletion on request, the centre as the owner of its data and Jamy as the processor.
- **A lawyer in Tashkent reviews before they go live**, together with the question of whether personal data of Uzbek citizens must be stored in Uzbekistan.
- After approval: public pages `/terms` and `/privacy`, linked from sign-up ("I agree"), sign-in and the menu.

## 8. Importing from other systems
- `.xls` (old Excel): today refused with "save as .xlsx". Adding a reader needs a library (SheetJS); decide whether it is worth it, or keep the message.
- ModMe: ModMe exports to Excel. With one real export file (names can be fake), Claude adds a preset that maps its columns automatically.
- Early centres: Jamy moves their data for free, by hand, from whatever they have. That is a process, not code.

## 9. Account emails (Yodgor)
Invites, password resets and sign-up confirmations are emails. Supabase's built-in sender is limited to a few emails an hour and is meant for testing.
- Check Supabase → Authentication → SMTP. If no custom sender is set: create an account with an email service (Resend or Brevo have free tiers), add its DNS records to the domain (jamy.uz once registered, or linguabc.xyz), set the sender to `Jamy <no-reply@...>`.
- Done when: an invite and a password reset reach a Gmail address within a minute and do not land in spam.

## 10. Test copy of the database (staging)
Every change goes straight to live data.
- A second Supabase project with the same migrations (0001-0072 without 0029/0030) and the fake demo centre (`demo-seed.sh`). Vercel preview deployments point at it, so every PR can be tried with fake accounts before it touches production.
- Decision still open: whose account. Firdavs's free plan allows 2 active projects and both are used (Zamin, LinguAlphabet); Yodgor's organisation may have room, or it is one more paid project.

## 11. Paid plans (Yodgor)
- Supabase: on the free plan, a project with no activity for about a week is paused and backups cannot be downloaded. Real centres need Pro.
- Vercel: the free Hobby plan is for non-commercial use only. Once centres pay, Pro.
