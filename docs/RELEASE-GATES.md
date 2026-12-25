# Release gates for 2 January 2027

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

**Order on the day:** back up, deploy the app, then apply the migrations one by one. For 0088 the app has to go first: the old app reads invitation codes from a column that 0088 closes. The new app works with either. If another migration needs the opposite order, that has to be settled before the day.

**Rolling back 0088** opens the holes it closed and brings back the slow pages. Prefer a fix forward.

## Settings and accounts
| # | Gate | Must | Proof | State |
|---|---|---|---|---|
| 17 | Supabase settings on Vercel, Production | must | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_STAGE=production`: `vercel env ls production` (names only) | NOT RUN |
| 18 | AI and voice keys | must | The same list: `OPENROUTER_API_KEY` or `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY`, `ASSESSMENT_DISPATCH_SECRET` | NOT RUN |
| 19 | Fish Audio model | must | `FISH_AUDIO_MODEL` is unset or `s2.1-pro`; `.env.example` says `s1` retires on 31 December | NOT RUN |
| 20 | Marking worker wakes up | must | On production: `select name from vault.secrets` has `assessment_dispatch_secret`, `select jobname, active from cron.job` lists the job; hand in one test answer | NOT RUN |
| 21 | Telegram bot | if it launches | `TELEGRAM_*` settings, `pg_net`, migration 0033, one linked test parent (`docs/TELEGRAM-BOT.md`) | NOT RUN |
| 22 | Spending limit at OpenRouter | must | openrouter.ai, Keys: a limit on the production key | NOT RUN |
| 23 | Spending limit at Fish Audio | must | fish.audio, Billing: a limit, or prepaid credit without automatic top-up | NOT RUN |
| 24 | Every live centre has an AI plan | must | `/platform/ai`. Without one, AI drafting stops when 0081 is applied | NOT RUN |
| 25 | Email sender | must | Supabase, Authentication, SMTP: a custom sender; an invitation and a password reset arrive at a Gmail and a Mail.ru address | NOT RUN |
| 26 | Paid hosting | must | Supabase Pro (daily backups, no pausing) and Vercel Pro (Hobby is non-commercial only) | NOT RUN |
| 27 | Privacy policy and terms | must | A lawyer has read them, and the published pages match | NOT RUN: `docs/legal/` holds drafts |
| 28 | Someone hears about errors | should | `ALERT_CHAT_ID` is set and a test alert arrived; the uptime check of 0074 is on | NOT RUN |

## Known and accepted, unless the founder says otherwise
- Anyone who signs up can open a centre, without a limit on how many.
- A self-registered owner can read the answer keys of the shared homework library. That is how the library works today.

## Decision
| | |
|---|---|
| Commit | |
| Date and time | |
| Gates not passed, and why that is acceptable | |
| Approved by (founder) | |
