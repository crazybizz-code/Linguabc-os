#!/usr/bin/env bash
# Disposable LOCAL rehearsal of docs/STAGING-MIGRATION-RUNBOOK.md: the 74-file
# baseline, 0078 + 0079 from PR #61 (0514889), rollback 0079 then 0078, re-apply.
# Local Postgres over the unix socket only; it drops and recreates $DB.
# Needs pg_cron in shared_preload_libraries with cron.database_name = $DB.
# Never point it at staging or production.
set -uo pipefail
REPO=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
W=${WORKDIR:-$(mktemp -d)}
DB=${DB:-jamy_stg_local}
BASE_COMMIT=c0408c1   # main: 0001-0077
PR_COMMIT=0514889     # PR #61 head: 0078, 0079 and rollbacks
SRC=$W/src; OUT=$W/out
rm -rf "$SRC" "$OUT"; mkdir -p "$SRC/migrations" "$SRC/rollback" "$OUT"
LEDGER=$OUT/ledger.tsv
printf 'seq\tkind\tfile\tsha256\tresult\tseconds\n' > "$LEDGER"

P() { psql -X -q -v ON_ERROR_STOP=1 -h /var/run/postgresql -d "$DB" "$@"; }
Q() { psql -X -qtA -v ON_ERROR_STOP=1 -h /var/run/postgresql -d "$DB" -c "$1"; }
die() { echo "STOP: $*"; exit 1; }

# ---------------------------------------------------------------- export pinned files
cd "$REPO"
git show $PR_COMMIT:supabase/tests/00_supabase_stub.sql > "$SRC/00_supabase_stub.sql"
for f in $(git ls-tree --name-only $BASE_COMMIT supabase/migrations/ | sort); do
  n=$(basename "$f")
  case "$n" in 0029_*|0030_*|0033_*|0078_*|0079_*) continue;; esac
  git show $BASE_COMMIT:"$f" > "$SRC/migrations/$n"
done
for n in 0078_assessment_engine 0079_active_role_and_academic_permissions; do
  git show $PR_COMMIT:supabase/migrations/$n.sql > "$SRC/migrations/$n.sql"
  git show $PR_COMMIT:supabase/rollback/$n.down.sql > "$SRC/rollback/$n.down.sql"
done
( cd "$SRC" && sha256sum -c --quiet - <<'EOF'
8156658c769c8204f075b68d0ef829a632bf629ef9e27dc68d71194d727b5bf7  migrations/0078_assessment_engine.sql
974bb6fb253eb1409fd0246be423f503718512c07fcf87023c7e92eb92d7bcbd  migrations/0079_active_role_and_academic_permissions.sql
77fcf0b4fe3390926296cec466b2b873eee26ef78ab98ac70d4e94d427cb9d5f  rollback/0078_assessment_engine.down.sql
c7824aa4ed2413571c6a8aa1b4f58de5f9bc35ee53474b29ca3eee60f651ddc2  rollback/0079_active_role_and_academic_permissions.down.sql
EOF
) || die "pinned checksums differ"
echo "checksums of 0078/0079 and rollbacks match the runbook"
BASELINE=($(ls "$SRC/migrations" | grep -vE '^00(78|79)_'))
echo "baseline files: ${#BASELINE[@]}"; [ "${#BASELINE[@]}" = 74 ] || die "expected 74 baseline files"

# ---------------------------------------------------------------- fresh database
psql -X -q -h /var/run/postgresql -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null || die "create db"
P -c "create schema _runbook; create table _runbook.applied (seq serial primary key, kind text not null, file text not null, sha256 text not null, applied_at timestamptz not null default clock_timestamp());" >/dev/null
P -1 -f "$SRC/00_supabase_stub.sql" >/dev/null || die "stub"

SEQ=0
# apply <kind> <path>: the file and its ledger row commit in ONE transaction (psql -1),
# so the ledger can never claim a file that rolled back.
apply() {
  local kind=$1 path=$2 name sha t0 rc
  name=$(basename "$path"); sha=$(sha256sum "$path" | cut -c1-64); SEQ=$((SEQ+1)); t0=$(date +%s.%N)
  P -1 -f "$path" -c "insert into _runbook.applied (kind, file, sha256) values ('$kind', '$name', '$sha')" >"$OUT/apply_$SEQ.log" 2>&1; rc=$?
  printf '%s\t%s\t%s\t%s\t%s\t%.1f\n' "$SEQ" "$kind" "$name" "$sha" "$([ $rc = 0 ] && echo ok || echo FAILED)" "$(echo "$(date +%s.%N) - $t0" | bc)" >> "$LEDGER"
  [ $rc = 0 ] || { cat "$OUT/apply_$SEQ.log"; die "$kind $name failed (exit $rc); its transaction rolled back"; }
}
snap() {  # schema dump without the ledger, plus cron jobs (no ids or run times)
  pg_dump -h /var/run/postgresql -s -N _runbook "$DB" | grep -v -e '^--' -e '^\\restrict' -e '^\\unrestrict' -e '^$' > "$OUT/$1.schema.sql"
  Q "select jobname, schedule, command, database, username, active from cron.job order by jobname" > "$OUT/$1.cron.txt"
  Q "select n.nspname||'.'||c.relname||' '||c.relkind::text||' rls='||c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app') order by 1" > "$OUT/$1.rels.txt"
}
same() {  # same <a> <b> <label>
  local ok=1
  diff -u "$OUT/$1.schema.sql" "$OUT/$2.schema.sql" > "$OUT/diff_$1_$2.schema" || ok=0
  diff -u "$OUT/$1.cron.txt" "$OUT/$2.cron.txt" > "$OUT/diff_$1_$2.cron" || ok=0
  if [ $ok = 1 ]; then echo "PASS  $3: schema dump and cron jobs identical ($(wc -l < "$OUT/$1.schema.sql") schema lines, $(wc -l < "$OUT/$1.cron.txt") jobs)";
  else echo "FAIL  $3"; head -30 "$OUT/diff_$1_$2.schema" "$OUT/diff_$1_$2.cron"; exit 1; fi
}
check() { local got; got=$(Q "$2" 2>&1); if [ "$got" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1: expected [$3] got [$got]"; FAILS=$((FAILS+1)); fi; }
FAILS=0

# ---------------------------------------------------------------- 1. baseline
for n in "${BASELINE[@]}"; do apply baseline "$SRC/migrations/$n"; done
echo "baseline: ${#BASELINE[@]} files applied"
check "ledger holds 74 baseline rows" "select count(*) from _runbook.applied where kind='baseline'" 74
check "0029/0030/0033 objects absent" "select count(*) from pg_class where relname in ('audio_segments','audio_jobs','telegram_dispatch_state')" 0
check "extensions: pg_cron yes, pg_net no" "select string_agg(extname, ',' order by extname) from pg_extension where extname in ('pg_cron','pg_net')" pg_cron
check "baseline cron jobs" "select string_agg(jobname, ',' order by jobname) from cron.job" "auto-billing,coin-expiry,extend-lessons,lead-reminders,payment-reminders,risk-digest,study-weeks,support-prune,uptime-check,weekly-reports"
check "app.aal_ok() from 0075 present" "select count(*) from pg_proc where proname='aal_ok' and pronamespace='app'::regnamespace" 1
snap s0077

# ---------------------------------------------------------------- 2. 0078
apply forward "$SRC/migrations/0078_assessment_engine.sql"
T78="'ai_plans','ai_limit_defaults','center_ai_limits','ai_model_prices','assignment_weights','assessment_jobs','assessment_job_items','submission_assessments','assessment_releases','speaking_audio_purges'"
check "0078: 10 tables, all RLS on" "select count(*) filter (where relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname in ($T78)" 10
check "0078: aal_required on all 10" "select count(*) from pg_policies where schemaname='public' and policyname='aal_required' and tablename in ($T78)" 10
check "0078: anon has no rights on them" "select count(*) from information_schema.role_table_grants where table_schema='public' and grantee='anon' and table_name in ($T78)" 0
check "0078: assessment cron jobs" "select string_agg(jobname||':'||active, ',' order by jobname) from cron.job where jobname like 'assessment-%'" "assessment-dispatch:true,assessment-retention:true"
check "0078: dispatch tick, nothing queued" "select app.assessment_dispatch_tick('assess')" "idle"
check "0078: retention tick stops before any HTTP (no Vault locally)" "select app.assessment_dispatch_tick('retention')" "no vault"
check "0078: finish_ai_request closed to authenticated" "select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where proname='finish_ai_request' and pronamespace='public'::regnamespace" f
check "0078: enqueue trigger on submissions" "select count(*) from pg_trigger where tgname='submissions_enqueue_assessment'" 1
snap s0078

# ---------------------------------------------------------------- 3. 0079
apply forward "$SRC/migrations/0079_active_role_and_academic_permissions.sql"
check "0079: 3 tables, RLS on, aal_required" "select count(*) from pg_class c where relnamespace='public'::regnamespace and relname in ('active_roles','mock_incidents','coin_adjusters') and relrowsecurity and exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='aal_required')" 3
check "0079: set_active_membership executable by authenticated" "select bool_and(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where proname='set_active_membership' and pronamespace='public'::regnamespace" t
check "0079: old academic write policies replaced" "select count(*) from pg_policies where schemaname='public' and policyname in ('assignments_insert','mock_sessions_write','mock_results_write','assignment_keys_write')" 0
check "0079: cron jobs unchanged by 0079" "select count(*) from cron.job" 12
snap s0079

# ---------------------------------------------------------------- 4. rollback 0079 then 0078
apply rollback "$SRC/rollback/0079_active_role_and_academic_permissions.down.sql"
snap r0079; same s0078 r0079 "rollback 0079 -> equals post-0078"
apply rollback "$SRC/rollback/0078_assessment_engine.down.sql"
snap r0078; same s0077 r0078 "rollback 0078 -> equals 74-file baseline"

# ---------------------------------------------------------------- 5. re-apply
apply reapply "$SRC/migrations/0078_assessment_engine.sql"
snap a0078; same s0078 a0078 "re-apply 0078 -> equals first 0078"
apply reapply "$SRC/migrations/0079_active_role_and_academic_permissions.sql"
snap a0079; same s0079 a0079 "re-apply 0079 -> equals first 0079"

echo; echo "supabase_migrations schema present locally: $(Q "select count(*) from pg_namespace where nspname='supabase_migrations'")"
echo "check failures: $FAILS"
[ $FAILS = 0 ] && echo "ALL STEPS PASSED" || exit 1
