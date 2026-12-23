#!/usr/bin/env bash
# 0081: racing AI requests against one budget and one hourly limit, and the
# rollback. Runs after 10_access_and_flows.sql on the same database.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-linguabc_test}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
as() {   # as <user suffix> <sql>
  psql -qtA -d "$DB" <<SQL 2>&1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000$1","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.3) \g /dev/null
$2
SQL
}
CENTER=$(q "select id from centers where slug = 'alpha'")
fresh() { q "update ai_requests set created_at = created_at - interval '40 days' where created_at > now() - interval '1 day'; update assessment_jobs set status = 'cancelled', finished_at = now() where status in ('pending', 'processing')" >/dev/null; }

# 79f. Ten people ask at once; the budget has room for three ($0.06 each).
fresh
q "insert into center_ai_limits (center_id, plan_code, monthly_budget_usd, features) values ('$CENTER', 'full', 0.20, null)
   on conflict (center_id) do update set plan_code = 'full', monthly_budget_usd = 0.20, features = null, valid_until = null, no_budget_cap = false" >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do
  u=$([ $((i % 2)) = 0 ] && echo a4 || echo a3)
  as $u "select 'got ' || claim_ai_request('$CENTER', 'generate', 'test/draft', 10000, 5000);" > "$OUT/b$i" & done; wait
got=$(cat "$OUT"/b* | grep -c '^got ' || true); no=$(cat "$OUT"/b* | grep -c 'Other AI work' || true)
held=$(q "select held from app.ai_spend('$CENTER')")
[ "$got" = 3 ] && [ "$no" = 7 ] && [ "$held" = 0.180000 ] || { cat "$OUT"/b*; fail "budget race: got=$got refused=$no held=$held"; }
echo "79f. ten racing requests: three fit the budget, seven are refused"

# 79g. A draft and the marking worker race for the last of the budget: never both.
fresh
SUB=$(q "select s.id from submissions s join homework h on h.id = s.homework_id join assignments a on a.id = h.assignment_id where a.title = 'Pinned essays' limit 1")
q "update center_ai_limits set monthly_budget_usd = 0.07 where center_id = '$CENTER';
   insert into assessment_jobs (center_id, submission_id, input_hash) select center_id, id, md5(answers::text) from submissions where id = '$SUB'" >/dev/null
as a4 "begin; select 'got ' || claim_ai_request('$CENTER', 'generate', 'test/draft', 10000, 5000); select pg_sleep(0.6); commit;" > "$OUT/d" & P1=$!
(sleep 0.5; psql -qtA -d "$DB" -c "set role service_role; select 'marking ' || count(*) from assessment_claim('test/model-x', false, 5, 120, '{assess-2026-12.2}')") > "$OUT/m" 2>&1 & P2=$!
wait $P1 $P2
total=$(q "select spent + held from app.ai_spend('$CENTER')")
[ "$(cat "$OUT"/d "$OUT"/m | grep -cE '^(got|marking [1-9])')" = 1 ] && [ "$(q "select $total <= 0.07")" = t ] || { cat "$OUT"/d "$OUT"/m; fail "draft and marking race: $total"; }
echo "79g. a draft and the marking worker never both take the last of the budget"

# 79h. One person, the 20th request of the hour, five times at once: one passes.
fresh
q "update center_ai_limits set monthly_budget_usd = 50 where center_id = '$CENTER';
   insert into ai_requests (center_id, user_id, kind, cost_usd, finished_at, ok) select '$CENTER', '00000000-0000-0000-0000-0000000000a4', 'generate', 0, now(), true from generate_series(1, 19)" >/dev/null
for i in 1 2 3 4 5; do as a4 "select 'got ' || claim_ai_request('$CENTER', 'extract', 'test/draft', 100, 100);" > "$OUT/h$i" & done; wait
got=$(cat "$OUT"/h* | grep -c '^got ' || true)
[ "$got" = 1 ] && [ "$(cat "$OUT"/h* | grep -c '20 requests per hour')" = 4 ] || { cat "$OUT"/h*; fail "hourly race: $got"; }
echo "79h. racing past the hourly limit: one passes"

# 79i. Rollback restores the 0080 schema; re-apply; plans that exist keep marking only.
R=${DB}_rb81
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 81 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0081_ai_cost_protection
rq() { psql -qtA -v ON_ERROR_STOP=1 -d "$R" -c "$1"; }
rq "insert into ai_plans (code, name, assessments_per_day, assessments_per_month, monthly_budget_usd) values ('old', 'Old', 5, 50, 3)" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0081 does not apply"; }
[ "$(rq "select features from ai_plans where code = 'old'")" = "{assessment}" ] || fail "an existing plan gained features"
[ "$(rq "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prosecdef
        and p.proname in ('ai_limits', 'ai_blocked', 'ai_month_start', 'ai_spend', 'ai_reservation', 'record_ai_usage', 'finish_ai_usage')
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")" = 0 ] || fail "internal functions are open"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0080 schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0081 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "79i. rollback restores the 0080 schema exactly; re-apply works"
