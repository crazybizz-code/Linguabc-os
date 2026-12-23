#!/usr/bin/env bash
# 0082: racing Jamy admins against Jamy's own budget, two marking calls
# against the last of a centre's budget, and the rollback. Runs after
# 10_access_and_flows.sql on the same database.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-linguabc_test}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }

# 80f. Ten requests by two Jamy admins at once; the budget has room for three ($0.06 each).
q "insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1'), ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
   update ai_requests set created_at = created_at - interval '40 days' where center_id is null;
   update ai_limit_defaults set platform_budget_usd = 0.20" >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do
  u=$([ $((i % 2)) = 0 ] && echo d1 || echo a1)
  psql -qtA -d "$DB" > "$OUT/p$i" 2>&1 <<SQL &
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000$u","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.3) \g /dev/null
select 'got ' || claim_admin_ai_request('test', 'test/draft', 10000, 5000);
SQL
done; wait
got=$(cat "$OUT"/p* | grep -c '^got ' || true); no=$(cat "$OUT"/p* | grep -c 'Other AI work' || true)
held=$(q "select held from app.ai_platform_spend()")
[ "$got" = 3 ] && [ "$no" = 7 ] && [ "$held" = 0.180000 ] || { cat "$OUT"/p*; fail "Jamy budget race: got=$got refused=$no held=$held"; }
q "delete from platform_admins where user_id = '00000000-0000-0000-0000-0000000000a1'; update ai_limit_defaults set platform_budget_usd = 20" >/dev/null
echo "80f. ten racing Jamy requests: three fit Jamy's own budget, seven are refused"

# 80g. Rollback restores the 0081 schema; re-apply.
R=${DB}_rb82
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 82 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0082_ai_cost_blockers
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0082 does not apply"; }
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public')
  and p.proname in ('ai_reservation', 'ai_platform_month', 'ai_platform_spend', 'wake_held_jobs', 'wake_held_jobs_tg', 'ai_reported_month', 'ai_cost_watch', 'ai_alert_tick', 'assessment_call_start', 'record_ai_bill', 'settle_lost_call')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
[ -z "$open" ] || fail "internal functions are open: $open"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0081 schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0082 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "80g. rollback restores the 0081 schema exactly; re-apply works"
