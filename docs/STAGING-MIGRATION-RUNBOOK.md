# Staging migration runbook: `lgpxwpbaygwlaakajofb` (Jamy Staging)

_Written 20 Dec 2026. Nothing in this runbook has been run yet. Every step needs the founder's go-ahead when it is run._

**Target:** the Supabase project `lgpxwpbaygwlaakajofb` only. Its `public` schema was empty on 20 Dec 2026, as listed through the read-only staging connector.

**Never use this runbook on production** (`qycffcuuavtlojkxrkiz`).

**Sources:**
- PR #61 (`claude/tender-wright-k23eg6`, head `0514889`, open draft);
- `supabase/tests/run.sh` with `PROD_SHAPE=1`;
- `supabase/tests/30_migration_order.sh`, `22_assessment_engine.sh` and `23_active_role.sh`;
- `docs/RELEASE-V1.md`, `docs/ASSESSMENT-STAGING.md`, `docs/CURRENT-STATE.md`;
- the commit messages of 0072–0077.

---

## 0. Before anything runs

| # | Precondition | Status |
|---|---|---|
| 0.1 | **A write path to staging.** The connected "Jamy Staging — Read Only" connector (`read_only=true`) cannot apply migrations. Applying needs one of: a second staging connector without `read_only` but still scoped to `project_ref=lgpxwpbaygwlaakajofb`, or `psql` with the staging connection string. The founder sets this up. The agent never widens the existing connector. | **open** |
| 0.2 | **Confirm the target before every write.** Run `select current_database(), inet_server_addr();` and compare it with the staging project. Also check that `public` is empty, or at the expected step. Production's connector is never used for any step here. | each step |
| 0.3 | **Pin the files.** Take every migration from one commit. 0001–0077 come from `main` (`c0408c1`). 0078 and 0079 and their rollbacks come from PR #61 head `0514889`. Check them against these sha256 sums: | |

```
8156658c769c8204f075b68d0ef829a632bf629ef9e27dc68d71194d727b5bf7  supabase/migrations/0078_assessment_engine.sql
974bb6fb253eb1409fd0246be423f503718512c07fcf87023c7e92eb92d7bcbd  supabase/migrations/0079_active_role_and_academic_permissions.sql
77fcf0b4fe3390926296cec466b2b873eee26ef78ab98ac70d4e94d427cb9d5f  supabase/rollback/0078_assessment_engine.down.sql
c7824aa4ed2413571c6a8aa1b4f58de5f9bc35ee53474b29ca3eee60f651ddc2  supabase/rollback/0079_active_role_and_academic_permissions.down.sql
```

| # | Precondition | Status |
|---|---|---|
| 0.4 | **Apply the way production was built.** Use one file per transaction (`apply_migration`, or `psql -1 -v ON_ERROR_STOP=1 -f`), named after the file without `.sql`. Never use `supabase db push` (`docs/DEPLOY-TELEGRAM-MIGRATIONS.md`). | rule |
| 0.5 | **Data.** Fake data only: `qa-*` centres and `qa.*@linguabc.test` users. No copy of production data. | rule |

---

## 1. Baseline: what the repo calls "production shape"

### 1.1 The order the repo actually tests
`PROD_SHAPE=1 bash supabase/tests/run.sh` (PR #61 version) applies, after the Supabase stub:

```
0001 … 0028, 0031, 0032, 0033, 0034 … 0077, (0078, 0079 on the PR branch)
```

It skips **only 0029 and 0030** (`NOT_ON_PROD='0029_audio_segments.sql|0030_audio_jobs.sql'`). PR #61 reports this run passing on 17 Dec.

### 1.2 Recommended staging baseline: the documented production state
The repo's own release record says production does **not** have 0033 either:
- `docs/RELEASE-V1.md`: "0031, 0032 and 0034–0071 applied … 0029/0030 not applied". It lists 0033 as "Still open: section 6 (Telegram go-live, 0033)".

So the staging baseline should be:

| Step | Files, in this order | Count |
|---|---|---|
| B1 | 0001 – 0015 | 15 |
| B2 | 0016 (`0016_ielts_questions.sql`) | 1 |
| B3 | 0017 – 0028 | 12 |
| B4 | 0031, 0032 | 2 |
| B5 | 0034 – 0071 | 38 |
| B6 | 0072, 0073, 0074, 0075, 0076, 0077 (production state not proven, see §2) | 6 |
| | **Baseline total** | **74** |

Then come 0078 and 0079 (§3).

0001–0077 is 77 files. Leaving out 0029, 0030 and 0033 gives 74.

**Why the baseline differs from `PROD_SHAPE=1` on 0033:**
- Repo evidence says 0033 is not on production.
- No later migration refers to 0033's objects. 0033 creates only `telegram_dispatch_state` and `app.tg_dispatch_tick()`, and schedules two cron jobs. Its `telegram-prune` job calls `app.tg_prune()`, which 0031 defines. A grep of 0034–0079 and every other rollback for both object names finds nothing.
- So leaving it out cannot break a later file.
- Including it would install `pg_net` and two cron jobs that production (per the docs) does not have.

**What the tests have not proven:** the exact 74-file set has never been run as one sequence. `PROD_SHAPE=1` still includes 0033. Before staging, add `0033_telegram_dispatch.sql` to `NOT_ON_PROD` in a local run and see it pass. That is a local test only, and the evidence for this baseline.

### 1.3 Skipped migrations and why

| Migration | Skipped on staging? | Why | Repo evidence |
|---|---|---|---|
| 0029 `audio_segments` | **yes** | Founder decision: "Never apply 0029 and 0030". Production stays on the direct Fish Audio path. | `RELEASE-V1.md` §3, `CURRENT-STATE.md` (25 Nov decision), `run.sh` `NOT_ON_PROD` |
| 0030 `audio_jobs` | **yes** | Same decision. It would also add the `expire-audio-jobs` cron job and a Realtime publication entry. | same |
| 0033 `telegram_dispatch` | **yes (recommended)** | Not applied to production per `RELEASE-V1.md`. It needs `pg_net` and Vault secrets, at Telegram go-live only. No later migration depends on it. | `RELEASE-V1.md` §3 step G and status line, `TELEGRAM-BOT.md` §F |
| 0016 | applied, but differently | Production recorded it as three entries (`0016_ielts_questions_part1/2/3`). The repo has one file. Staging applies the single file. If the tool's size limit refuses it, split it the same three ways and record that. | `CURRENT-STATE.md` "Migrations applied to production" |

The repo has no other gaps. All numbers from 0001 to 0077 exist once each.

---

## 2. Repo evidence versus unverified production facts

| Migration | What the repo proves | What is **not** verified about production |
|---|---|---|
| **0029** | Merged. Repeated founder decision not to apply it. The whole suite passes without it (`PROD_SHAPE=1`). `30_migration_order.sh` §35 shows it can still be applied later, after 0031–0033. | That production's `schema_migrations` really lacks it today. The last recorded read was 11 Dec (`RELEASE-V1.md`). |
| **0030** | Same as 0029. Its rollback was tested on a local Supabase stack (`STAGING-QA-AUDIO.md`). | Same as 0029. |
| **0033** | Not applied as of 11 Dec ("Still open: … 0033"). On 25 Nov production had `pg_cron` but not `pg_net` (`CURRENT-STATE.md`, `ASSESSMENT-STAGING.md` P2). | **The docs contradict each other.** `ASSESSMENT-STAGING.md` (15 Dec) says production has "working jobs such as `telegram-dispatch`". That job only comes from 0033. Whether 0033 and `pg_net` are on production now is **unknown**. Settle it with a read-only `list_migrations`, `select extname from pg_extension` and `select jobname from cron.job` on production, with approval. |
| **0072** `telegram_locale` | Merged 11 Dec (#50), after the 10 Dec release. Its rollback was tested to restore the schema. | **No record that it was applied.** `RELEASE-V1.md` stops at 0071. `LAUNCH-READINESS.md` plans a staging copy with "0001-0072". |
| **0076** `support_bot` | Merged 12 Dec (#55). The rollback chain 0076 → 0073 was tested to restore the schema. It adds the `support-prune` cron job. Vault (`support_config`) is optional and read at run time. | **No record that it was applied.** It is unknown whether its Vault secrets or webhook exist on production. |
| **0077** `support_ack_10min` | Merged 12 Dec (#56). Its rollback restores the 0076 rule. | **No record that it was applied.** |
| 0073–0075 (for completeness) | Merged 11 Dec. The 0075 commit says only "dry runs on production inside rolled-back transactions", which means **not applied** at that time. | No record that any of them was applied later. |
| 0078 / 0079 | Not applied anywhere (PR #61 is a draft). | — |

Two dependencies make the 0072–0077 question matter:
- **0078 and 0079 need 0075.** Both create `aal_required` restrictive policies that call `app.aal_ok()`, which 0075 defines. They fail on a database without 0075.
- **The rollbacks were proven against "0077".** 22 §76e and 23 §77c compare against a reference built from all files up to 0077 or 0078. That run does not use `PROD_SHAPE`, so it includes 0029, 0030 and 0033.

`ASSESSMENT-STAGING.md` P11 says 0078 goes in "by the same route as 0001–0077". That is an assumption written into a plan, not a record of 0072–0077 being applied.

**Consequence:**
- Staging can safely take 0072–0077, because 0078 was built and tested on top of them.
- Staging then proves nothing about production until production's migration list is read (read-only, with approval) and compared with §1.2.
- If production lacks any of 0072–0077, those must be applied there before 0078. That is a separate production decision.

---

## 3. Staging-only steps: apply 0078 and 0079

### 3.1 Before 0078
1. **Baseline done.** §1.2 is applied and checked. `select count(*) from supabase_migrations.schema_migrations;` returns 74 (or 76 if 0016 was split into three parts).
2. **Extensions.**
   - `select extname from pg_extension where extname in ('pg_cron','pg_net','supabase_vault');`
   - Expected: `pg_cron` (created by 0026) and `supabase_vault` (Supabase default). There is no `pg_net`, because 0033 was skipped.
3. **Cron jobs from the baseline.**
   - `select jobname, schedule, active from cron.job order by 1;`
   - Expected: `payment-reminders`, `extend-lessons`, `auto-billing`, `lead-reminders`, `weekly-reports`, `study-weeks`, `coin-expiry`, `risk-digest`, `uptime-check`, `support-prune`.
   - Not expected: `telegram-*` or `expire-audio-jobs`.
   - `uptime-check` and `support-prune` do nothing without their Vault entries. Leave Vault empty.
4. **Schema snapshot.**
   - Record `pg_dump -s --schema=public --schema=app` of staging as `staging_0077.sql`. This is the reference for the rollback check.
   - With MCP only, use the catalogue queries in §3.4 instead and save their output.
5. **Snapshot of the project** (Supabase backup, or note the point in time). This is optional on staging, but it is a rehearsal of production.

### 3.2 Apply 0078
6. Apply `0078_assessment_engine` (pinned file, one transaction).
   - It schedules `assessment-dispatch` and `assessment-retention`, because `pg_cron` exists.
   - The dispatch tick returns `'no pg_net'` until §3.3 step 12, so nothing calls out.
7. Verify 0078 (all read-only):
   - Tables: `ai_plans`, `ai_limit_defaults`, `center_ai_limits`, `ai_model_prices`, `assignment_weights`, `assessment_jobs`, `assessment_job_items`, `submission_assessments`, `assessment_releases`, `speaking_audio_purges` exist, with RLS on: `select relname, relrowsecurity from pg_class where relnamespace='public'::regnamespace and relname in (…);`
   - Each of those tables has an `aal_required` restrictive policy. `anon` holds no grant on them.
   - `select jobname, active from cron.job where jobname like 'assessment-%';` returns 2 rows, both active.
   - `select app.assessment_dispatch_tick('assess');` returns `'no pg_net'`, or "nothing due".
   - `finish_ai_request` is no longer executable by `authenticated`: `select has_function_privilege('authenticated', 'public.finish_ai_request(…)', 'execute');` returns false. Take the exact signature from `\df`.
   - Run `get_advisors` (security) and note any new findings.
8. Role checks in **one transaction that ends in `rollback`**, in a throwaway `qa-*` centre (the method in `docs/SECURITY.md`: `set_config('request.jwt.claims', …)` + `set local role authenticated`):
   - A stranger is refused `set_assessment_settings` and `set_center_ai_limits`.
   - An owner cannot set `auto_release` while `auto_release_allowed` is false (§77d).
   - A student cannot read `assessment_job_items`.
   - A student's submission with an open question creates one `assessment_jobs` row.
   - After `rollback`, the counts are back to their earlier values.

### 3.3 Apply 0079
9. **Pre-check** (on staging these are all empty, but this rehearses the production read-only checks in `docs/ROLE-SEPARATION.md`): centres without an academic manager, owners or admins who mark, admins with academic memberships, auto-release set by an admin, users with more than one membership.
10. Apply `0079_active_role_and_academic_permissions` (pinned file, one transaction).
11. Verify 0079:
    - `active_roles`, `mock_incidents` and `coin_adjusters` exist, with RLS on and an `aal_required` policy.
    - `set_active_membership` exists and is executable by `authenticated`.
    - In one transaction ending in `rollback`, as a `qa-*` user who holds two memberships (owner and mentor), with `request.jwt.claims` holding `sub` and `session_id`:
      - With no choice made, the user acts as owner, the most senior role.
      - After `set_active_membership(<mentor>)`, the user acts as mentor only. An owner-only RPC is refused.
      - `set_active_membership` with someone else's membership id is refused.
      - An admin cannot mark or override, but can record attendance and a mock incident.
      - An academic manager is refused manual coins until the owner authorizes them. After that, a reason shorter than 10 characters is refused, and the grant writes one `audit_log` row.
    - Run `get_advisors` again.
12. **Optional, separate approval: live dispatch on staging.**
    - Run `create extension if not exists pg_net;`.
    - Add the Vault entries `assessment_dispatch_url` and `assessment_dispatch_secret`, plus the optional bypass pair for a protected preview (`docs/ASSESSMENT-STAGING.md` step 3–4).
    - Then run staging steps 5–8 and the recovery drills from that doc.
    - This step **configures secrets**, so it is out of scope until the founder asks.

### 3.4 Rollback rehearsal (staging only)
Always roll back in reverse order: 0079 first, then 0078.

13. **Roll back 0079.**
    - Export `mock_incidents` if it holds anything (it doesn't on staging).
    - Run the pinned `rollback/0079_active_role_and_academic_permissions.down.sql` in one transaction.
    - Verify:
      - `active_roles`, `mock_incidents` and `coin_adjusters` are gone;
      - `set_active_membership` is gone;
      - the policies `assignments_insert`, `mock_sessions_write`, `mock_results_write` and `assignment_keys_write` are back;
      - the schema diff against a post-0078 snapshot is empty (the claim of 23 §77c).
14. **Roll back 0078.**
    - Run the pinned `rollback/0078_assessment_engine.down.sql` in one transaction.
    - It unschedules `assessment-dispatch` and `assessment-retention`, and drops every AI assessment table, type and function.
    - Verify:
      - `select count(*) from cron.job where jobname like 'assessment-%'` returns 0;
      - the schema diff against `staging_0077.sql` is empty (the claim of 22 §76e);
      - the other cron jobs from step 3 are still there.
    - If step 12 was done, remove the Vault entries too. `pg_net` can stay.
15. **Re-apply.** Apply 0078 again, then 0079, and repeat steps 7 and 11. This proves the rollback leaves the database re-appliable, as §76e and §77c claim.
16. **Record.** Write the results into this file: date, who approved, pass or fail per step, and any diff output. Note any difference from the local results (§76e and §77c were proven on full shape, with 0029, 0030 and 0033; staging is the first run on the 74-file shape).

#### Schema snapshot without `pg_dump` (MCP only)
Run each query before and after, and diff the output:

```sql
select n.nspname, c.relname, c.relkind, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app') order by 1,2;
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','app','storage') order by 1,2,3;
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), md5(pg_get_functiondef(p.oid)), p.proacl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') order by 1,2,3;
select table_schema, table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema in ('public','app') order by 1,2,3,4;
select jobname, schedule, command, active from cron.job order by 1;
```

---

## 4. Out of scope until asked
- Applying anything, to staging or production.
- Changing the staging connector's permissions.
- `pg_net`, Vault secrets, Vercel environment variables.
- Any production read.

The production questions in §2 (0029, 0030, 0033, 0072–0077, `pg_net`, `cron.job`) each need a read-only check with the founder's approval, on the production connector, before the production rollout of 0078 and 0079 is planned.
