# Release V1: from `claude/release-v1` to production

_Written 9 Dec 2026._

**Status, 11 Dec 2026:** released on 10 Dec. Backup taken first; 0031, 0032 and 0034–0071 applied to production one file per transaction (recorded in `supabase_migrations.schema_migrations`); 0029/0030 not applied; #44 (V1 + Jamy rename), #45 (0071) and #46 (Excel exports) merged and deployed. Post-release checks passed: Supabase advisors (no real findings), page and API status codes, grants compared with a local production-shape build, every scheduled job dry-run as owner with rollback, and an end-to-end role test in a throwaway `qa-smoke-*` centre inside a rolled-back transaction. Still open: section 6 (Telegram go-live, 0033).

`claude/release-v1` holds everything: `main` plus PRs #36 (Telegram bot), #37 (expenses), #38 (admin operations), #39 (mentor KPIs), #40 (mentor mocks), #42 (centre settings), #43 (study suggestions) and the stacked branches up to `claude/payme` (0040–0066), plus 0067–0068 made on this branch. Checked on 9 Dec: full SQL suite and `PROD_SHAPE=1` pass, bot e2e 5/5, `test:ts` 81/81, `tsc`, `eslint`, `next build` clean, and every page opens without an error as owner, admin, mentor, student and parent on a local copy.

## 1. Before starting
1. Read the production migration list (Supabase MCP `list_migrations`, read only). As of 25 Nov it had 0001–0028. Write down what is there now; skip anything already applied.
2. Export a backup: Supabase dashboard → Database → Backups, or `pg_dump` of the `public` schema. The only real centre is Convora (`convora-5hqe`).
3. Generate `PAYMENT_KEYS_SECRET` (`openssl rand -base64 32`) and store it somewhere safe outside the repo. Losing it means every centre re-enters its Payme key.

## 2. Server settings (Vercel → Project → Settings → Environment Variables, Production)
| Name | Needed for | If missing |
|---|---|---|
| `PAYMENT_KEYS_SECRET` | Payme (0066) | Settings says online payments are not set up; nothing else breaks |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_DISPATCH_SECRET` | Telegram bot (#36) | The bot stays off; the Parents page says it is not set up |
| `OPENROUTER_API_KEY` or `GEMINI_API_KEY` | AI drafts, AI feedback, speaking feedback | AI buttons show an error; everything else works |

Already set and unchanged: Supabase URL and keys, `NEXT_PUBLIC_SITE_URL`, Fish Audio.

## 3. Migrations, in this order
Apply each with MCP `apply_migration`, name = file name without `.sql`, content = the file from `claude/release-v1`. After each group, run the role check in a rolled-back transaction with a throwaway `qa-*` centre, then `get_advisors`.

**Never apply 0029 and 0030** (audio segment cache and voice workers; production stays on the direct Fish Audio path). Everything below was tested without them (`PROD_SHAPE=1`).

| Step | Migrations | Notes |
|---|---|---|
| A | 0031, 0032 | Telegram tables and read functions. No visible change. Skip if already applied. |
| B | 0034 | Expenses. |
| C | 0035, 0036, 0037, 0038, 0039 | Admin operations, mentor KPIs, mentor mocks, centre settings, Telegram queue health. **0038 removes direct updates to `centers`: deploy the code (step 4) within minutes after it**, or renaming the centre fails meanwhile. |
| D | 0040–0048 | Rolling lessons, void reasons, auto-billing, re-enrolment, leads, fee changes, import, group attendance, credits. 0040 and 0042 add pg_cron jobs. |
| E | 0049–0058 | Payroll, billing plans, lead reminders, coins, discounts, group import, Multilevel, weekly report, streaks, coin prizes. Adds pg_cron jobs (see section 5). |
| F | 0059–0068 | AI feedback, speaking homework (creates the private bucket `speaking-answers`), review pending, students who may leave, bot plan labels, leaving and retention, group economics, Payme, Payme link in the bot, moving a package/course student refused. |
| G (later) | 0033 | Telegram dispatch. Needs `pg_net` and two Vault secrets; do it at Telegram go-live (section 6), not now. |

0033 is the only migration that needs an extension the project does not have. All others apply on Postgres 17 with `pg_cron` (already on).

## 4. Deploy the code
Merge `claude/release-v1` into `main` (one merge commit; the PRs above can then be closed as included). Vercel deploys `main` to production. Wait for the deployment to finish, then:
- Sign in as the Convora owner and open Dashboard, Students, Payments, Reports, Settings. Each should open without an error.
- Settings: rename the centre and rename it back (checks 0038 with the new code).

## 5. Scheduled jobs that start running (pg_cron, times UTC)
| Job | When | From |
|---|---|---|
| `extend-lessons` | daily 01:00 | 0040 |
| `auto-billing` | daily 00:00 | 0042 |
| `lead-reminders` | daily 04:00 | 0051 |
| `weekly-reports` | Saturday 05:00 | 0056 (owner switch in Settings) |
| `study-weeks` | Sunday 20:00 | 0057 |
| `coin-expiry` | 1st of the month 00:30 | 0058 |
| `risk-digest` | Monday 04:00 | 0062 |
`payment-reminders` (0026) already runs. Check them with `select jobname, schedule, active from cron.job order by 1;`.

Auto-billing (0042) starts **off** for centres that exist when it is applied, so Convora gets no automatic invoices until the owner switches it on (Payments page). New centres start with it on.

## 6. Telegram go-live (separate, after the release works)
Order from `docs/TELEGRAM-BOT.md`: set the four env vars → redeploy → `setWebhook` with the secret → enable `pg_net` → put the dispatch URL and secret in Vault → apply 0033 → link one test parent and send a test notice.

## 7. Payme for a centre (when one is ready)
The centre owner, in Settings → Online payments: cashier ID, key (test key first), the endpoint URL shown there pasted into the Payme cabinet, account field `invoice_id`. Run Payme's sandbox checks at test.paycom.uz, then switch to live with the IKPU and package codes.

## 8. Rollback
- Code: revert the merge commit on `main`; Vercel redeploys the previous version.
- Database: run the `supabase/rollback/<file>.down.sql` scripts in reverse order, newest first. Each was tested to restore the schema exactly. Scripts that drop tables delete their data (expenses, payroll, coins, leads, Payme settings): export first.
