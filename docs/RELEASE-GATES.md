# Release gates (written for 2 January 2027)

**The pilot moved to 4 January. Order and go/no-go list: `docs/RELEASE-JANUARY-4.md`.** The table of settings and accounts below (17–28) is still used.

Go only when every gate marked **must** says PASS, on the exact commit that will be released, and the founder says yes.

- **PASS**: run on 25 December 2026 on branch `wt/d-security` (migrations 0001-0082 and 0088), on a local database. **Run these again on the release commit**: the other workstreams' migrations (0083-0087) were not in it.
- **FAIL**: run, and not good enough.
- **NOT RUN**: nobody has checked it for this release.

## Code and database
| # | Gate | Must | Proof | State |
|---|---|---|---|---|
| 1 | Types and lint | must | `npx next typegen && npx tsc --noEmit && npx eslint src` | PASS |
| 2 | App tests | must | `npm run test:ts` | PASS, 212 of 212 |
| 3 | Database tests | must | `su postgres -c "bash supabase/tests/run.sh"` ends with `ALL TESTS PASSED`, and exit code 0 | PASS |
| 4 | No centre sees another's data | must | Section 81 of the same run. Read its list of functions it could not fully exercise | PASS: 58 tables and 8 views for 6 roles, 116 functions |
| 5 | Build | must | `npm run build` | PASS with local settings |
| 6 | Known holes in packages | must | `npm audit --omit=dev` | PASS, 0 found |
| 7 | Speed | must | `su postgres -c "DB=lt_load bash supabase/tests/load/load.sh"`, nothing marked "over 200 ms" in the first table | PASS (`docs/LOAD-TEST.md`) |
| 8 | Browser test of every role | must | `tests/e2e/`, see `docs/LOCAL-QA.md` | NOT RUN |

## Release, backup and rollback
| # | Gate | Must | Proof | State |
|---|---|---|---|---|
| 9 | Production has the migrations we think | must | On production, read only: `select version, name from supabase_migrations.schema_migrations order by version`. Expected: 0001-0077 without 0029, 0030, 0033 | NOT RUN |
| 10 | Rehearsal on production's shape | must | `su postgres -c "DB=lt_rehearsal bash supabase/tests/rehearse_production.sh"` ends with `REHEARSAL PASSED` | PASS on made-up rows |
| 11 | Rollback | must | Step 6 of the same script | PASS |
| 12 | Backup and restore | must | Step 5 of the same script | PASS locally |
| 13 | Backup of production, restored somewhere else | must | `pg_dump -Fc` just before the release, `pg_restore` into an empty project, compare row counts | NOT RUN |
| 14 | The release on staging | must | Staging has every new migration, and the role check in `docs/STAGING-CHECKLIST-AUDIO.md` and `docs/V1-ACCEPTANCE.md` passed there | NOT RUN |
| 15 | Supabase's own advisors | must | Security and performance advisors on staging after the last migration, no errors | NOT RUN |
| 16 | `jit` is off | should | On a new connection: `show jit` says `off`. If not, the database owner runs `alter database postgres set jit = off` | NOT RUN |

### Order on the day (the only order; other documents point here)
Neither "app first" nor "all migrations first" is safe. The app changes over between 0087 and 0088:

1. Back up production (gate 13). Set every Vercel Production variable of gates 17-18 first; a missing one fails the build or stops AI marking.
2. Apply **0078 to 0087**, one by one, each in one transaction. The live app keeps working, except AI drafts for centres without an AI plan (from 0081) and its record of AI usage (from 0078). So go to step 3 straight away.
3. Deploy the **new app**. Check sign-in, one homework and one invitation.
4. In `/platform/ai`, give each live centre its AI plan. Set the two Vault secrets of the marking worker (`docs/ASSESSMENT-STAGING.md`).
5. Apply **0088**, then **0089** if the lead link is in the release.
6. Apply **0090**, and only then deploy the app that needs it. Order, checks, settings and the way back: `docs/RELEASE-0090.md`.

**Going back**
- After step 2 or 3: redeploy the old app. Leave 0078-0087 in place: the old app works on them, and their rollbacks delete new data (AI marking history, chat, materials, subscriptions).
- After step 5: run the rollbacks of **0089, then 0088, first**, and only then redeploy the old app. This opens the holes 0088 closed and brings back the slow pages, so prefer a fix forward.

Tested on 25 December 2026 on a local database (0001-0077 without 0029 and 0030) with `tests/e2e/pilot-qa.mjs`; live app = `main` (`c0408c1`), new app = `claude/lead-link` (`c573335`):

| Database | Live app | New app |
|---|---|---|
| 0077 | 25 of 25 | 23 of 25: students cannot hand in homework |
| 0087 | 25 of 25 | 25 of 25 |
| 0088 | fails: no student invitations | 25 of 25 |
| 0088 and 0089 rolled back | 25 of 25 | 25 of 25 |
| 0089, applied again | not run | 25 of 25, and the lead link test |

No table lost or gained a row in the rollback of 0089 and 0088. Not covered locally: real AI calls, the marking worker on Vercel, email. **Repeat on staging** before the day.

## Settings and accounts
| # | Gate | Must | Proof | State |
|---|---|---|---|---|
| 17 | Supabase settings on Vercel, Production | must | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_STAGE=production`: `vercel env ls production` (names only) | NOT RUN |
| 18 | AI and voice keys | must | The same list: the eight feature keys in `.env.example` with `AI_REQUIRE_FEATURE_KEYS=on`, `AI_STUDENT_PRIVACY=confirmed` (after the check in `docs/SECURITY.md`, "AI providers"), `ASSESSMENT_DISPATCH_SECRET` | NOT RUN |
| 19 | Fish Audio model | must | `FISH_AUDIO_MODEL` is unset or `s2.1-pro`; `.env.example` says `s1` retires on 31 December | NOT RUN |
| 20 | Marking worker wakes up | must | On production: `select name from vault.secrets` has `assessment_dispatch_secret`, `select jobname, active from cron.job` lists the job; hand in one test answer | NOT RUN |
| 21 | Telegram bot | if it launches | `TELEGRAM_*` settings, `pg_net`, migration 0033, one linked test parent (`docs/TELEGRAM-BOT.md`) | NOT RUN |
| 22 | Spending limit at OpenRouter | must | openrouter.ai, Keys: a limit on each production key | NOT RUN |
| 22a | Overall AI limit in the app | must, with 0090 | `/platform/ai`, "Overall AI limit": the amount chosen for production, not the $30 it starts with | NOT RUN |
| 23 | Spending limit at Fish Audio | must | fish.audio, Billing: a limit, or prepaid credit without automatic top-up | NOT RUN |
| 24 | Every live centre has an AI plan | must | `/platform/ai`. Without one, AI drafting stops when 0081 is applied | NOT RUN |
| 25 | Email sender | must | Supabase, Authentication, SMTP: a custom sender; an invitation and a password reset arrive at a Gmail and a Mail.ru address | NOT RUN |
| 26 | Paid hosting | must | Supabase Pro (daily backups, no pausing) and Vercel Pro (Hobby is non-commercial only) | NOT RUN |
| 27 | Privacy policy and terms | must | A lawyer has read them, and the published pages match | NOT RUN: `docs/legal/` holds drafts |
| 28 | Someone hears about errors | should | `ALERT_CHAT_ID` is set and a test alert arrived; the uptime check of 0074 is on | NOT RUN |

## Known and accepted, unless the founder says otherwise
- Anyone who signs up can open a centre, without a limit on how many.
- Until 0098 is applied, a self-registered owner can read the answer keys of the shared homework library (`docs/HOMEWORK-P0.md`).

## Decision
| | |
|---|---|
| Commit | |
| Date and time | |
| Gates not passed, and why that is acceptable | |
| Approved by (founder) | |
