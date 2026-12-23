#!/usr/bin/env bash
# Automatic assessment (0078) under concurrency, and its rollback.
#   76b. a double-clicked submit queues one job
#   76c. two workers claim at once: one gets the job
#   76d. two mentors release at once: one wins, the other is told to reload
#   76e. the rollback restores the 0077 schema exactly; re-applying works
#   76f. parallel claims cannot both spend the last of a centre's budget
# Runs after 10_access_and_flows.sql (uses its centre, group and users).
set -euo pipefail
DB=${DB:-linguabc_test}
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
as() {   # as <user suffix> <sql...>: runs one session as that user (stdin)
  psql -qtA -d "$DB" <<SQL 2>&1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000$1","role":"authenticated"}', false) \\g /dev/null
set role authenticated;
$2
SQL
}
svc() {
  psql -qtA -d "$DB" <<SQL 2>&1
set role service_role;
$1
SQL
}
fail() { echo "FAIL: $*"; exit 1; }

CENTER=$(q "select id from centers where slug = 'alpha'")
GROUP=$(q "select id from groups where name = 'AI group'")
ASSIGN=$(q "select id from assignments where title = 'Essay and a question'")
MENTOR=$(q "select mentor_id from groups where id = '$GROUP'")
q "update centers set assessment_enabled = true, assessment_policy = 'mentor_approval' where id = '$CENTER'" >/dev/null
q "insert into center_ai_limits (center_id, plan_code) values ('$CENTER', 'pilot') on conflict (center_id) do update set plan_code = 'pilot', assessments_per_day = null, assessments_per_month = null, monthly_budget_usd = null, no_budget_cap = false, auto_release_allowed = false" >/dev/null
HW=$(q "insert into homework (center_id, assignment_id, group_id, assigned_by, due_at) values ('$CENTER', '$ASSIGN', '$GROUP', '$MENTOR', now() + interval '2 days') returning id" | head -1)
# nothing else may be due while this runs
q "update assessment_jobs set run_after = now() + interval '1 day' where status = 'pending'" >/dev/null

# ---------------------------------------------------------------- 76b
submit() { as a5 "begin; select save_submission('$HW', '{\"q1\":0,\"e1\":\"Race essay about my town.\"}', true); select pg_sleep(1); commit;"; }
submit > "$OUT/s1" & P1=$!
sleep 0.2
submit > "$OUT/s2" & P2=$!
wait $P1 $P2 || true
OK=$(cat "$OUT/s1" "$OUT/s2" | grep -c '^submitted$' || true)
DUP=$(cat "$OUT/s1" "$OUT/s2" | grep -c 'already submitted' || true)
SUB=$(q "select s.id from submissions s join students st on st.id = s.student_id join memberships m on m.id = st.membership_id where s.homework_id = '$HW' and m.user_id = '00000000-0000-0000-0000-0000000000a5'")
JOBS=$(q "select count(*) from assessment_jobs where submission_id = '$SUB'")
[ "$OK" = 1 ] && [ "$DUP" = 1 ] && [ "$JOBS" = 1 ] || fail "double submit: ok=$OK dup=$DUP jobs=$JOBS"
echo "76b. a double-clicked submit queues one job"

# ---------------------------------------------------------------- 76c
claim() { svc "begin; select count(*) from assessment_claim('x', true, 5, 120, '{assess-2026-12.2}'); select pg_sleep(1.5); commit;"; }
claim > "$OUT/c1" & P1=$!
sleep 0.3
claim > "$OUT/c2" & P2=$!
wait $P1 $P2 || true
GOT=$(cat "$OUT/c1" "$OUT/c2" | grep -E '^[0-9]+$' | awk '{n += $1} END {print n + 0}')
STATE=$(q "select status || ':' || attempts from assessment_jobs where submission_id = '$SUB'")
[ "$GOT" = 1 ] && [ "$STATE" = "processing:1" ] || fail "concurrent claims: got=$GOT state=$STATE"
echo "76c. two workers claim at once: one gets the job"

# ---------------------------------------------------------------- 76d
JOB=$(q "select id from assessment_jobs where submission_id = '$SUB'")
TOKEN=$(q "select lease_token from assessment_jobs where id = '$JOB'")
svc "select assessment_item_save('$JOB', '$TOKEN', 'e1', '{\"band\":6,\"criteria\":[{\"name\":\"Task Response\",\"band\":6},{\"name\":\"Coherence and Cohesion\",\"band\":6},{\"name\":\"Lexical Resource\",\"band\":6},{\"name\":\"Grammatical Range and Accuracy\",\"band\":6}]}'); select assessment_complete('$JOB', '$TOKEN', '{}', '[]')" >/dev/null
AID=$(q "select id from submission_assessments where job_id = '$JOB'")
release() { as "$1" "begin; select release_assessment('$SUB', '$AID', $2, null, null); select pg_sleep(1.5); commit;"; }
release a4 70 > "$OUT/r1" & P1=$!
sleep 0.3
release a3 40 > "$OUT/r2" & P2=$!
wait $P1 $P2 || true
WON=$(cat "$OUT/r1" "$OUT/r2" | grep -cE '^[0-9a-f-]{36}$' || true)
LOST=$(cat "$OUT/r1" "$OUT/r2" | grep -c 'changed by someone else' || true)
RELS=$(q "select count(*) from assessment_releases where submission_id = '$SUB'")
SCORE=$(q "select score::int from submissions where id = '$SUB'")
NOTES=$(q "select count(*) from notifications where data->>'kind' = 'homework_reviewed' and data->>'homework_id' = '$HW'")
[ "$WON" = 1 ] && [ "$LOST" = 1 ] && [ "$RELS" = 1 ] && [ "$SCORE" = 70 ] && [ "$NOTES" -ge 1 ] || fail "concurrent releases: won=$WON lost=$LOST releases=$RELS score=$SCORE"
NOTES_ONE=$(q "select count(*) from notifications n join memberships m on m.id = n.recipient_id where n.data->>'kind' = 'homework_reviewed' and n.data->>'homework_id' = '$HW' group by m.id order by 1 desc limit 1")
[ "$NOTES_ONE" = 1 ] || fail "a family member got $NOTES_ONE notices"
echo "76d. two mentors release at once: one wins, the other is told to reload; one notice each"

# ---------------------------------------------------------------- 76f
# Budget room for one question ($0.05 each, the per-item figure for a model
# with no price). Two workers claim two jobs of the centre at the same time:
# one job is taken with its reservation; the other is not taken while the
# first claim holds the centre, and afterwards waits for the reservation.
SPENT=$(q "select coalesce(sum(r.cost_usd), 0) from ai_requests r, centers c where c.id = '$CENTER' and r.center_id = c.id and r.created_at >= date_trunc('month', now() at time zone coalesce(c.timezone, 'Asia/Tashkent')) at time zone coalesce(c.timezone, 'Asia/Tashkent')")
q "update center_ai_limits set monthly_budget_usd = $SPENT + 0.07 where center_id = '$CENTER'" >/dev/null
HW2=$(q "insert into homework (center_id, assignment_id, group_id, assigned_by, due_at) values ('$CENTER', '$ASSIGN', '$GROUP', '$MENTOR', now() + interval '2 days') returning id" | head -1)
as a5 "select save_submission('$HW2', '{\"q1\":0,\"e1\":\"Budget race one.\"}', true);" >/dev/null
as a7 "select save_submission('$HW2', '{\"q1\":0,\"e1\":\"Budget race two.\"}', true);" >/dev/null
claim2() { svc "begin; select count(*) from assessment_claim('x', true, 1, 120, '{assess-2026-12.2}'); select pg_sleep(1.5); commit;"; }
claim2 > "$OUT/b1" & P1=$!
sleep 0.3
claim2 > "$OUT/b2" & P2=$!
wait $P1 $P2 || true
GOT=$(cat "$OUT/b1" "$OUT/b2" | grep -E '^[0-9]+$' | awk '{n += $1} END {print n + 0}')
LIVE=$(q "select count(*) from assessment_jobs j join submissions s on s.id = j.submission_id where s.homework_id = '$HW2' and j.status = 'processing'")
svc "select count(*) from assessment_claim('x', true, 5, 120, '{assess-2026-12.2}')" >/dev/null
HELD=$(q "select string_agg(coalesce(j.hold_reason, j.status::text), ',' order by j.hold_reason nulls first) from assessment_jobs j join submissions s on s.id = j.submission_id where s.homework_id = '$HW2'")
RES=$(q "select sum(j.reserved_usd) from assessment_jobs j join submissions s on s.id = j.submission_id where s.homework_id = '$HW2'")
[ "$GOT" = 1 ] && [ "$LIVE" = 1 ] && [ "$HELD" = "processing,budget_reserved" ] && [ "$RES" = "0.050000" ] || fail "budget race: got=$GOT live=$LIVE held=$HELD reserved=$RES"
q "update center_ai_limits set monthly_budget_usd = null where center_id = '$CENTER'" >/dev/null
q "update assessment_jobs set status = 'cancelled', finished_at = now() where status in ('pending', 'processing')" >/dev/null
echo "76f. two workers at once cannot both take the last of the budget"

# ---------------------------------------------------------------- 76e
cd "$(dirname "$0")/.."
R=${DB}_rb78
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" -c "create database ${R}_ref" >/dev/null 2>&1
for d in "$R" "${R}_ref"; do
  psql -q -1 -v ON_ERROR_STOP=1 -d "$d" -f tests/00_supabase_stub.sql >/dev/null 2>&1
  for f in migrations/*.sql; do
    # up to 0077 only: later migrations build on 0078
    n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 78 ] && continue
    psql -q -1 -v ON_ERROR_STOP=1 -d "$d" -f "$f" >/dev/null 2>&1
  done
done
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/0078_assessment_engine.sql >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/0078_assessment_engine.down.sql >/dev/null 2>&1
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then
  head -20 "$OUT/schema.diff"; fail "rollback does not restore the 0077 schema"
fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/0078_assessment_engine.sql >/dev/null 2>&1 || fail "re-applying 0078 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "76e. rollback restores the 0077 schema exactly; re-apply works"
