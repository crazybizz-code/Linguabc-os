# Student logins made by Jamy (0115)

Status: built and tested on a local stack only. Not on staging, not on production.

A centre gives a student a login (`jamy-7k3q9x`) and a temporary password. No email, phone number or SMS is needed.
The centre sends both to the student in a private Telegram chat. Accounts from invitations (phone or email) stay exactly as they are.

## For the centre
- **One student:** Students → Add student → *Make a login*, or the button on the student's page.
- **Many:** Students → Import from Excel, then *Make logins*. Or Students → *Student logins*: everybody who can't log in yet, by group.
- Each password is shown **once**, with its own copy button (address, login and password as one message). Leaving with passwords not copied asks first.
- If the connection breaks, press *Continue*. Nobody gets two accounts.
- **Password forgotten:** if the student connected Telegram, *Reset password* sends the link there, as before (owner or administrator). If not, only the **owner** can press *New temporary password*.
- Brothers and sisters may share one phone number. The import refuses the same name with the same number (or the same name without a number), says what to do when it is somebody else, and points out a shared name or number.
- Two different people with one name and one number: with two different dates of birth the import takes both. The same file sent twice, also at the same moment, adds nobody twice.
- Guides to hand out, in Uzbek, Russian and English: `docs/guides/administrator.html`, `docs/guides/student.html` (print as PDF).

## For the student
Jamy Learn → login and temporary password → choose an own password (8 characters or more). Nothing else opens before that.
The temporary password works for 14 days.

## Rules, and where they are enforced
| Rule | Where |
|---|---|
| Who makes logins: owner, administrator, own centre only, 25 a call, 500 a day per centre | `prepare_student_logins` |
| One account per student, also with two windows or a repeated request | row locks, unique keys, the run's key, `student_login_account` |
| A password can be made again only by the same person, within 30 minutes, if the screen never confirmed it and nobody signed in | `prepare_student_logins` |
| Nothing before the password is changed: no table, function, file or page, also when Supabase is called directly | `app.aal_ok()`, which stands before every table and function |
| Pages lead to `/first-password`; `/api`, the exam's and the lesson's addresses answer 403 | `src/proxy.ts` (for the person's sake; the database is the lock) |
| The password is changed only through our server, one request at a time | `start_first_password`, `finish_first_password` (server key only) |
| Another temporary password: owner only, without Telegram only (or the owner says that the Telegram is lost, which disconnects it), 5 a day per student, 50 per centre | `start_login_replacement` |
| It ends every session first, then sets the password, then tells student and parents, without the password | `start_…` and `finish_login_replacement` |
| Every step is in `audit_log` (`student_logins`): who, whom, how they made sure | `app.log_student_login` |

The password is made by the app's server (`crypto.randomInt`, 12 signs, 59 bits), given to Supabase Auth, which keeps a hash, and
returned in one answer. No table, log, notification, cookie or browser storage holds it.

Supabase Auth needs an address, so the account has `<login>@login.linguabc.xyz`. It is never mailed, can't be signed up with through
Jamy, and an account with such an address that our server did not mark (`app_metadata.student_login`) is never used for a login.

**Limits to know.** Whoever sends the password can read it until the student changes it: that is how hand delivery works. Ask students
to log in the same day. An owner who replaces a password can get into that student's account; it is always visible to the student, the
parents and the audit log.

## Before staging or production
- Set the sign-in limits, see "Many at once". **Without this a class cannot start together.**
- Apply after the login guard (0114): `scripts/staging-release.sh apply logins`, then the app. The older app works with 0115; the new app without 0115 says "Logins aren't available yet".

## Many at once
Supabase Auth counts per address ([its table](https://supabase.com/docs/guides/auth/rate-limits)), and everybody reaches it through our
server. A centre's Wi-Fi is one address too, so passing on the visitor's address (`Sb-Forwarded-For`) would not help a class.

| Dashboard → Authentication → Rate limits | Counts | Standard | For the pilot |
|---|---|---|---|
| Sign-ins and token refreshes (`rate_limit_token_refresh`) | passwords, and every open app once an hour | 150 in 5 minutes | **600** |
| Sign-ups, sign-ins and user updates (`rate_limit_otp`) | choosing a new password; registration | 30 in 5 minutes | **600** |

On top of that Supabase always takes 30 at once. Read the values on the project before changing them, and write them down.
The exact change, and why 600 is enough for the first value, is in `LOGIN-LIMITS.md`. Nothing is raised without its own approval. **Until the
second value is raised, hand out the logins in groups of about 30, five minutes apart**: with the standard value 37 of 110 still had no
password of their own after 6½ minutes.
The price: somebody guessing passwords directly at Supabase gets more tries per address. Temporary passwords have 59 bits, logins are
random; people's own passwords are the weaker side. After the first weeks the second value can go back down.

The app (`src/lib/auth/busy.ts`, `session-check.ts`) asks again for up to 18 seconds, then says "too many people", never "wrong
password", and keeps the session of a device whose renewal was refused.

Measured on the local stack with the limits enforced, 110 students from one address (`tests/e2e/logins-load.mjs`; start the local
`gotrue` container with `GOTRUE_RATE_LIMIT_HEADER=X-Forwarded-For`, `GOTRUE_RATE_LIMIT_TOKEN_REFRESH` and `GOTRUE_RATE_LIMIT_OTP`):

| Limits | 110 arrive within | Signing in | Own password | Back after an hour |
|---|---|---|---|---|
| Standard, before this fix | 1 s | 80 told "wrong password" | 60 still without one after 3½ min | 80 logged out |
| Standard | 1 min | 48 told to wait, all in after 2 min | 75 told to wait, **37 still without one after 6½ min** | nobody logged out |
| **1,800 / 600** | 20 s | all in at once | 14 told to wait, all done after 36 s | all in at once |
| 1,800 / 1,800 | 1 s | all in, the last after 19 s | all done, the last after 20 s | all in, the last after 17 s |

The hosted service, Vercel's addresses and the real network were not measured.

## The way back
Put the older app back first. `supabase/rollback/0115_student_logins.down.sql` refuses
1. while an active student still has a temporary password (nothing would make them change it any more);
2. while other such logins exist, unless told that the centres know: `LOGINS_KEPT=yes scripts/staging-release.sh undo 0115`.

Accounts, memberships and results stay. The older app doesn't know logins: those students would sign in with
`<login>@login.linguabc.xyz` and their own password until 0115 is back. Applied again, it finds every account.

Tests: `supabase/tests/49v_student_logins.sh`, `tests/ts/logins.test.mjs`, `tests/e2e/logins-qa.mjs`.
