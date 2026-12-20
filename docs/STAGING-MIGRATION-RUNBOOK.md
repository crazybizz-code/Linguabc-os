# Staging migration runbook: `lgpxwpbaygwlaakajofb` (Jamy Staging)

_Written 20 Dec 2026. Nothing has been run against staging. The local rehearsal (§5) and the local test of the staging apply script (§6) passed. Every staging step needs the founder's go-ahead when it is run._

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
| 0.1 | **Write path (decided 20 Dec): local `psql`** with the staging connection string. The founder enters it at run time, and it is never stored in the repo. The "Jamy Staging — Read Only" connector stays read-only and is used only for read checks. | decided; not run |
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
| 0.4 | **One file per transaction**: `psql -X -1 -v ON_ERROR_STOP=1 -f <file>`. Never use `supabase db push` (`docs/DEPLOY-TELEGRAM-MIGRATIONS.md`). See §4 for how the run records what it applied. | rule |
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

**What the tests have proven:** the 74-file set applies cleanly on local Postgres 16 with the stub and `pg_cron` (§5, 20 Dec). `PROD_SHAPE=1` in `run.sh` still includes 0033, and the full SQL suite has not been run on the 74-file shape.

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
1. **Baseline done.** §1.2 is applied and checked. `bash supabase/staging/apply-staging.sh check` reports `ledger: 74 of 76 applied; next pending: 0078_assessment_engine` (§6). `supabase_migrations.schema_migrations` is not filled by psql.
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

## 4. How the psql run records what it applied

**`psql` writes no migration history.** Supabase's history table, `supabase_migrations.schema_migrations`, is filled only by the Supabase CLI or the MCP `apply_migration` tool. Production's history came from `apply_migration`. A `psql -f` run leaves that table untouched. On a new project the table may not even exist. So on staging, the dashboard and `list_migrations` will **not** show files applied with psql. Don't read an empty list there as "nothing applied".

The rehearsal script (`supabase/staging/rehearse-local.sh`) keeps two records of its own:
1. **A ledger in the database, written in the same transaction as the file.** It runs `psql -1 -f <file> -c "insert into _runbook.applied (kind, file, sha256) …"`. With `-1`, the file and the ledger row commit or roll back together. So a ledger row means the file committed, and a failed file leaves no row. `kind` is `baseline`, `forward`, `rollback` or `reapply`. Rollbacks are rows of their own, so the net state is the last row for each migration. The `_runbook` schema sits outside `public` and `app`, and the schema comparisons leave it out.
2. **A log file** (`ledger.tsv`) with sequence, kind, file, sha256, ok or FAILED, and seconds, plus one psql output file per step. The run stops at the first failure.

**Decided 20 Dec:** staging keeps only the private `_runbook.applied` ledger and the local log file. Nothing is written to `supabase_migrations.schema_migrations`, and `supabase db push` is not used. The staging apply script is `supabase/staging/apply-staging.sh` (§6). Its ledger has `migration`, `action` (`apply` or `rollback`), `file`, `sha256`, `git_commit`, `applied_by` and `applied_at`.

## 5. Local rehearsal results (20 Dec 2026)

**Where it ran:**
- A disposable local database `jamy_stg_local`: Postgres 16.16, unix socket, with the repo's Supabase stub (`supabase/tests/00_supabase_stub.sql`) and `pg_cron` 1.6.2.
- No `pg_net`, and no Vault.
- No connection to staging or production. No secrets.

**Script:** `supabase/staging/rehearse-local.sh`. It takes 0001–0077 from `c0408c1`, and 0078, 0079 and their rollbacks from `0514889`, checked against the sha256 sums in §0.3.

The run passed. All 80 steps committed. These are the results:

| Check | Result |
|---|---|
| 74 baseline files (order in §1.2), each in one transaction | 74/74 ok; ledger has 74 `baseline` rows |
| No 0029, 0030 or 0033 objects; `pg_cron` present, `pg_net` absent; `app.aal_ok()` (0075) present | pass |
| Baseline cron jobs | exactly the 10 in §3.1 step 3 |
| 0078: 10 tables with RLS and `aal_required`, no `anon` grants, `assessment-dispatch` and `assessment-retention` active, `finish_ai_request` closed to `authenticated`, enqueue trigger present | pass |
| 0078 dispatch tick | `'assess'` → `idle` (nothing queued); `'retention'` → `no vault` (stops before any HTTP) |
| 0079: `active_roles`, `mock_incidents`, `coin_adjusters` with RLS and `aal_required`; `set_active_membership` executable; the four old academic write policies gone; cron jobs unchanged (12) | pass |
| Roll back 0079 → compare with post-0078 | `pg_dump -s` identical (10,538 lines), cron identical (12 jobs) |
| Roll back 0078 → compare with the 74-file baseline | `pg_dump -s` identical (9,125 lines), cron identical (10 jobs) |
| Re-apply 0078, then 0079 | each identical to its first apply (10,538 and 10,835 lines, 12 jobs) |
| Negative control | baseline vs post-0078 differ by 1,447 dump lines, post-0078 vs post-0079 by 455, so the comparison does catch changes |

**What this does not prove:**
- Real Supabase on Postgres 17: Auth, Storage, Vault, `pg_net` and the dashboard history are not in the stub.
- Behaviour by role. The SQL suite `10_access_and_flows.sql` was not run on this shape.
- Anything about production's actual migration list (§2).

The run did confirm one point §1.2 left open: the exact 74-file set applies cleanly.

## 6. Staging apply script: `supabase/staging/apply-staging.sh`

This is a separate script from `rehearse-local.sh` and shares no code with it. Nothing has been run against staging.

**What it guarantees:**
- **No drop, recreate or reset.** It sends only the pinned files and its own ledger statements. It has no `drop database`, `db reset` or `db push`, and it never touches `supabase_migrations`.
- **Target check before any write**, in three layers:
  1. **Connection settings.** The host must be `db.lgpxwpbaygwlaakajofb.supabase.co` (user `postgres`), or a `*.pooler.supabase.com` session pooler on port 5432 (user `postgres.lgpxwpbaygwlaakajofb`). Any setting that contains the production ref is refused. Connection strings are refused. Every inherited `PG*` variable (for example `PGHOSTADDR` or `PGSERVICE`) is cleared, so nothing can redirect the connection.
  2. **Server checks.** The `auth` and `storage` schemas must exist, the server must be Postgres 15 or newer, and the database must carry the marker `jamy-staging:lgpxwpbaygwlaakajofb` as the comment on schema `_runbook`. The one-time `bootstrap` creates the marker, and refuses unless `public` is empty. Production's `public` is not empty, so production can never be bootstrapped.
  3. **Inside every write transaction.** The marker is checked again, under an advisory lock. The transaction also checks the ledger: the file must not already be applied; the previous file must be applied; 0078 cannot be rolled back while 0079 is applied.
- **Pinned checksums.** All 78 files (74 baseline, 0078, 0079 and the two rollbacks) are read with `git show <commit>:<path>` from `c0408c1` and `0514889`, and checked against sha256 sums built into the script. One mismatch stops the run before it connects. Reading from git means Windows line-ending settings cannot change the files.
- **One transaction per file.** The script runs `psql -1 -v ON_ERROR_STOP=1 -f pre.sql -f <migration> -f post.sql`. The migration and its ledger row commit together, or both roll back.
- **Stops at the first failure.**
- **Typed confirmation.** Before any write, the operator types the staging ref.
- **No credentials logged.** The password is typed at a hidden prompt and kept only in the script's environment, and psql never prompts (`-w`). The log records host, port, user and database, but never the password. As a last step the script searches the log for the password and empties the log if it finds it.

**Commands, in order:**

| Step | Command | Writes? |
|---|---|---|
| 1 | `check` | no: shows target, marker, ledger, extensions, cron jobs |
| 2 | `bootstrap` | creates `_runbook` (ledger and marker) once |
| 3 | `apply --through 0077` | the 74-file baseline; then do the checks in §3.1 |
| 4 | `apply --through 0078` | 0078; then do the checks in §3.2 |
| 5 | `apply --through 0079` | 0079; then do the checks in §3.3 |
| 6 | `rollback 0079`, then `rollback 0078` | rehearsal §3.4; then `apply --through 0079` again |

Running the same command again is safe: files already applied are skipped.

**Local test of the script (20 Dec)**

This used a scratch copy of the script in which only the Supabase host check was patched to allow the local socket. It ran on disposable local Postgres 16.16 with the stub and `pg_cron`. All 20 scenarios passed:
- `check` before bootstrap is read-only;
- `apply` before bootstrap is refused;
- bootstrap is refused when `public` is not empty;
- a wrong confirmation is refused;
- bootstrap works once, and a second bootstrap is refused;
- the 74-file baseline applies, giving 74 ledger rows and no `supabase_migrations` schema;
- a repeat run has nothing to do;
- a forced failure in 0078 (a table named like one of 0078's) stops the run, with no ledger row and no 0078 objects left behind;
- 0078 and 0079 apply;
- `rollback 0078` while 0079 is applied is refused;
- rolling back 0079, then 0078, works;
- a second rollback is refused;
- after both rollbacks the schema equals the rehearsal baseline;
- re-applying gives a schema equal to the rehearsal after 0079;
- a wrong marker is refused;
- a wrong checksum stops the run before it connects;
- the test password appears in none of the 14 logs.

The unchanged script's connection guards were also tested. It refuses the production host, the production pooler user, an unknown host, the wrong pooler user, the transaction-pooler port, a connection string and the wrong direct user. It stops before any password prompt, connection or log file.

**Not tested:**
- **Real Supabase.** The first staging run is also the first time this baseline is applied with psql as the `postgres` role. On Supabase that role is not a superuser. `create extension pg_cron` / `btree_gist`, `storage.buckets` inserts and policies on `storage.objects` are expected to work, but have not been proven this way.
- **Windows.** The script was not run under Git Bash on Windows. It allows for the Windows-specific parts: it strips CRLF from psql output, Git Bash converts paths for `psql.exe`, and `.gitattributes` keeps LF in `supabase/staging/*.sh`.

### Running it on Windows

Use **Git Bash**, not PowerShell or cmd.

1. **Install the tools (once).**
   - Git for Windows, which includes Git Bash.
   - The PostgreSQL client. In the EDB PostgreSQL 17 installer, select only **Command Line Tools**. No local server is needed.
2. **Open Git Bash in the repository** and get both pinned commits plus the branch with the script:
   ```bash
   cd /c/path/to/Linguabc-os
   ```
   ```bash
   git fetch origin main claude/stoic-dijkstra-yjy2um 0514889cc80686baeb9b7f85d2b862c3db2a6d7c
   ```
   ```bash
   git checkout claude/stoic-dijkstra-yjy2um
   ```
3. **Put psql on PATH** for this window, then check the version (13 or newer):
   ```bash
   export PATH="/c/Program Files/PostgreSQL/17/bin:$PATH"
   ```
   ```bash
   psql --version
   ```
4. **Connection settings.** Open the Supabase dashboard of the project whose URL contains `lgpxwpbaygwlaakajofb`, then **Connect**, then **Session pooler**. Copy the host and user. The user must be `postgres.lgpxwpbaygwlaakajofb`. The direct host `db.lgpxwpbaygwlaakajofb.supabase.co` often needs IPv6, so use the session pooler unless you know IPv6 works. Set these values (not the password):
   ```bash
   export STAGING_PGHOST="<pooler host from the dashboard, e.g. aws-0-eu-central-1.pooler.supabase.com>"
   ```
   ```bash
   export STAGING_PGUSER="postgres.lgpxwpbaygwlaakajofb"
   ```
   Optional, for stricter TLS: download the CA certificate in Database settings, under SSL. Use a Windows-style path:
   ```bash
   export STAGING_PGSSLROOTCERT="C:/Users/<you>/Downloads/prod-ca-2021.crt"
   ```
5. **Read-only check first:**
   ```bash
   bash supabase/staging/apply-staging.sh check
   ```
   Type the staging database password at the hidden prompt (if you don't know it, reset it in the staging dashboard). Expected result: `not bootstrapped yet … public relations: 0`.
6. **Then, one step at a time, each after a go-ahead**, with the checks from §3 between steps:
   ```bash
   bash supabase/staging/apply-staging.sh bootstrap
   ```
   ```bash
   bash supabase/staging/apply-staging.sh apply --through 0077
   ```
   ```bash
   bash supabase/staging/apply-staging.sh apply --through 0078
   ```
   ```bash
   bash supabase/staging/apply-staging.sh apply --through 0079
   ```
   Each write asks you to type `lgpxwpbaygwlaakajofb` first.
7. **Logs** are in `C:\Users\<you>\jamy-staging-logs\` (one file per run). They hold no password. Close the Git Bash window when finished, so the password leaves memory.

**If something goes wrong:**
- `$'\r': command not found` means the script was checked out with CRLF line endings. Run `git checkout -- supabase/staging/apply-staging.sh` after pulling `.gitattributes`.
- A `STOP:` line means nothing after it ran. The failing file's transaction rolled back, and the log shows psql's error.

## 7. Out of scope until asked
- Applying anything, to staging or production.
- Changing the staging connector's permissions.
- `pg_net`, Vault secrets, Vercel environment variables.
- Any production read.

The production questions in §2 (0029, 0030, 0033, 0072–0077, `pg_net`, `cron.job`) each need a read-only check with the founder's approval, on the production connector, before the production rollout of 0078 and 0079 is planned.
