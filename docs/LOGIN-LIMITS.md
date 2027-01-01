# Sign-in limits: a class at once, and password guessing

For the CTO's review. Nothing here has been changed on staging or production.

## What was wrong
Supabase Auth counts sign-ins **per address** ([its table](https://supabase.com/docs/guides/auth/rate-limits)). Everybody reaches it through our server, so the whole platform shares a few addresses. With the standard limits, 110 students at once: 80 were told "wrong password", and 80 were logged out an hour later, when the app renewed their sessions.

## What the app does now (no migration; `src/lib/auth/busy.ts`, `session-check.ts`, `src/proxy.ts`)
- "Too many" (429) is asked again after about 1, 2, 4 and 5 seconds (plus up to half as long by chance), then said as it is, in three languages. Never "wrong password".
- Supabase refuses before it looks at the password, so asking again is **not** another guess. One press makes at most 5 requests and lasts at most about 18 seconds.
- A renewal that was refused as too many never ends a session: the page waits and opens by itself.

## Who may guess passwords, and how often
Checked in the code of `5b88ee6` and on the local stack:

| Protection | Before | With migration 0114 (`claude/login-guard`) |
|---|---|---|
| Per address, at Supabase | 150 in 5 min, **shared by all our visitors** | the same, see below |
| Per account | **none** | 10 wrong from one address, 50 from everywhere, in 15 min |
| Per visitor of our pages | **none** | 300 wrong in 15 min (a class shares one address) |
| One visitor using up everybody's sign-ins | **possible** | 300 wrong in 15 min at most per address; several addresses together still can |
| Guesses sent **straight to Supabase**, past our pages | only Supabase's limit per address | **the same: 0114 can't see them** |

The public key is in every browser, so anybody can send guesses straight to Supabase from their own address. There the limit we raise is the only one. Per address and day:

| `rate_limit_token_refresh` | Guesses per address and day |
|---|---|
| 150 (standard) | 43,200 |
| **600 (proposed)** | **172,800** |
| 1,800 (proposed first, withdrawn) | 518,400 |

Random passwords are out of reach at any of these. Common ones ("12345678") are not, at the standard limit either. What helps there:
1. **Leaked password protection** (Authentication → Passwords): refuses known passwords when one is chosen. On record as off for production. Doesn't change existing ones.
2. **Two-step sign-in for owners and administrators.** In the app already; not compulsory.
3. **CAPTCHA** at Supabase (Turnstile): the only thing that also stops guesses past our pages. Needs work in every form, and our own server-side checks. After the pilot.
4. Supabase's own hook for counting wrong passwords is for its Team and Enterprise plans only.

`Sb-Forwarded-For` (Supabase then counts our visitors by their own address) needs a secret key for every sign-in and a switch in the dashboard. It keeps one visitor from using up everybody's sign-ins, but a class on one Wi-Fi still counts as one. After the pilot.

## Measured
Local stack, limits enforced, 110 students from one address (`tests/e2e/login-load.mjs`; `gotrue` started with `GOTRUE_RATE_LIMIT_HEADER=X-Forwarded-For`, `GOTRUE_RATE_LIMIT_TOKEN_REFRESH`, `GOTRUE_RATE_LIMIT_OTP`):

| Limits (sign-ins / user updates) | 110 arrive within | Signing in | New password | Back after an hour |
|---|---|---|---|---|
| 150 / 30, app before this fix | 1 s | 80 told "wrong password" | 60 still without one after 3½ min | 80 logged out |
| 150 / 30 | 1 min | 48 told to wait, all in after 2 min | 75 told to wait, 37 still without one after 6½ min | nobody logged out, all in after 2 min |
| 300 / 30 | 1 min | 10 told to wait, all in after 37 s | | 54 see the waiting page, all in after 85 s |
| **600 / 30** (Library release) | 1 min | **all in at once** | | **all in at once** |
| **600 / 600** (with 0113) | 1 min | **all in at once** | **all at once** | **all in at once** |
| 600 / 600 | 20 s | 13 told to wait, all in after 37 s | 13 told to wait, all after 36 s | 44 see the waiting page, all in after 35 s |
| 1,800 / 600 | 20 s | all in at once | 14 told to wait, all after 36 s | all in at once |

Not measured: the hosted service, Vercel's addresses, a real network.

## The change, exactly
Project by project, staging first. Each with its own written approval.

| Setting (Authentication → Rate Limits) | Name in the API | Standard | Full Library release | When 0113 (student logins) goes live |
|---|---|---|---|---|
| Sign-ins and token refreshes | `rate_limit_token_refresh` | 150 / 5 min | **600** | 600 |
| Sign-ups, sign-ins, user updates | `rate_limit_otp` | 30 / 5 min | unchanged | **600** for the weeks in which passwords are handed out, then back |
| Everything else | | | unchanged | unchanged |

### 1. Read and write down (changes nothing)
The full answer of this address also holds secrets, so only these names are printed. `SUPABASE_ACCESS_TOKEN` is a personal token of the CTO; never in chat or GitHub.
```bash
export PROJECT_REF=lgpxwpbaygwlaakajofb   # staging
curl -sf "https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  | jq '{rate_limit_token_refresh, rate_limit_otp, rate_limit_verify, rate_limit_email_sent, rate_limit_anonymous_users, security_sb_forwarded_for_enabled, security_captcha_enabled, password_hibp_enabled, password_min_length, mfa_totp_enroll_enabled, mfa_totp_verify_enabled}' | tee auth-before.json
```
### 2. Order
1. The app with the retry fix (and 0114, if approved) is live and passes its checks.
2. Step 1 above is saved with date and name.
3. Change one value in the dashboard, save, run step 1 again: only that value may differ.
4. Load test on staging (below). Production only after it passes.

### 3. Back
- **The limits:** put the values of `auth-before.json` back in the same place, run step 1 and compare. Nobody is logged out by this. Do it at once when guessing is suspected: with the new app a lower limit means waiting, not wrong answers.
- **The app:** the previous deployment. Before that, no class should start together: the old app says "wrong password" again.
- **0114:** `supabase/rollback/0114_login_guard.down.sql`. The app goes on without it.

### 4. Watch in the first week
Supabase → Logs → Auth: number of 429 (should be near 0) and of 400 on `/token` (wrong passwords). Many 400 for one account, or thousands a day: lower the limit, and the person changes the password.

## Load test on staging
**Needs written approval: it writes on staging** (one throwaway centre `qa-load-…`, up to 110 accounts `qa.load.…@linguabc.test`) and needs the changed limits. No mail, no Telegram, no AI, no real centre.

- **Who and when:** the CTO, on one computer, when nobody tests on staging. About 30 minutes, without removing the test data.
- **Before:** the release is on staging and its walk passes; a fresh verified backup; `auth-before.json`; `main` and production are not involved. The script refuses any other target.
- **Run** from a clean checkout of the approved commit, with staging's four values set as for the other staging walks:
```bash
LOAD_APPROVED=yes QA_BASE=https://staging.jamy.space N=5 OVER=5 node --no-warnings tests/e2e/login-load.mjs
```
```bash
LOAD_APPROVED=yes QA_BASE=https://staging.jamy.space N=30 OVER=20 node --no-warnings tests/e2e/login-load.mjs
```
```bash
LOAD_APPROVED=yes QA_BASE=https://staging.jamy.space N=110 OVER=60 node --no-warnings tests/e2e/login-load.mjs
```
Each step only after the one before passed, 10 minutes apart. It signs in, sets a new password, and comes back with a session that has to be renewed. With `rate_limit_otp` still at 30, add `PASSWORDS=no`. When 0113 is on staging, `tests/e2e/logins-load.mjs` does the same with Jamy's own logins (still to be allowed on staging).

| Passes when | |
|---|---|
| Wrong answers | 0 "wrong password", 0 logged out |
| At the first press | at least 100 of 110 in; the others are told to wait |
| Everybody in | within 2 minutes of arriving |
| Server | no 5xx but the waiting page (503); database connections below 80 % |

- **Stop at once** on: a 5xx at sign-in, somebody logged out, staging slow for others, or any row outside the test centre.
- **Read the address question off the Auth log:** how many different addresses the 110 came from. If Vercel uses several, the real room is larger than measured here.
- **After:** the limits stay or go back (section 3). Remove the test centre and accounts as in `docs/SECURITY.md`, "How to delete a QA centre", with its own approval: the script prints the names.

## The browser error found on the way
"An unexpected response was received from the server", once in a portal walk under load. Cause: the bell and the chat badge ask the server in the background every 30 to 60 seconds and when the window gets the focus. If the session has just ended (or the sign-in service is silent), the answer is the login page, which that code can't read, and nobody caught the error. Made to happen every time on the old code; the bell, the badge and the open chat now ignore it and ask again later. Nothing was lost or shown to the wrong person. Pressing a button in a portal after the session has ended still gives the browser's error page instead of the login page; reloading leads to the login.

Found in the same place, old and not fixed here: a chat message that arrives in the instant somebody opens that chat appears only with the next refresh, up to 30 seconds later. Nothing is lost.

## Questions for the CTO
1. What are the values of step 1 on staging and on production today?
2. 600 instead of 150 for sign-ins and renewals: agreed, given the table of guesses?
3. 0114 with the Library release? Recommended **before** the limit is raised. It is the smaller and the earlier one, and the release scripts go by number: then it should become 0113 and student logins 0114. Neither is applied anywhere, so swapping is safe now.
4. Leaked password protection on, and two-step sign-in compulsory for owners and administrators?

## 0114 in short (`claude/login-guard`, not applied anywhere)
- `app.login_attempts`: two keyed hashes (account, visitor's address) and the time, kept an hour. Nobody can read it; only the server may call the two functions.
- Counted **before** the password is checked, one at a time per account: 40 guesses at once, 10 are looked at. Taken back when the password was right or not looked at. Unknown accounts are counted the same, so the answer doesn't say who has an account.
- Used by the login pages, "change password" and connecting Telegram for recovery.
- If 0114 is missing or broken, people still log in (an error is logged): the app and the migration can go in any order.
- **The price:** somebody who keeps guessing can close one person's login for 15 minutes at a time. 10 wrong ones close it only from the same address; closing it everywhere takes 50. Recovery by Telegram or email stays open.
- The visitor's address comes from Vercel's `x-real-ip`. To check on staging that a visitor can't set it: eleven wrong passwords, each with another made-up `x-real-ip`, must end in "too many wrong passwords".
- Tests: `supabase/tests/49w_login_guard.sh`, `tests/ts/guard.test.mjs`, `tests/e2e/login-guard-qa.mjs`.
- Not done until its number is decided: its step in `scripts/staging-release.sh` and `production-release.sh`, and the merge with `claude/student-logins`.
