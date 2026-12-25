#!/usr/bin/env bash
# 0083: racing saves of a spoken answer, the hand-in at the deadline without
# a browser, and the rollback. Runs on its own copy of the database left by
# 10_access_and_flows.sql.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
as() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-0000000000$1\",\"role\":\"authenticated\"}', false)" -c "set role authenticated" -c "$2" | tail -n +2; }

C=$(q "select id from centers where slug = 'alpha'"); G=$(q "select id from groups where name = 'AI group'")
A=$(as a3 "select create_custom_assignment('$C', 'Race test', 'speaking', 'B2', 'upload', null,
  '[{\"id\":\"q1\",\"type\":\"speak\",\"task\":\"speaking_p1\",\"prompt\":\"Home?\",\"max_seconds\":45},{\"id\":\"q2\",\"type\":\"speak\",\"task\":\"speaking_p2\",\"prompt\":\"Card\",\"max_seconds\":120},{\"id\":\"q3\",\"type\":\"speak\",\"task\":\"speaking_p3\",\"prompt\":\"Why?\",\"max_seconds\":60}]', '{}', p_exam => 'speaking')")
H=$(as a3 "select assign_homework('$A', '$G', now() + interval '2 days')")
as a5 "select start_exam('$H')" >/dev/null
S=$(q "select student_id from submissions where homework_id = '$H' and status = 'in_progress'")

# 83r. Six takes of the same answer saved at once: exactly one is kept.
for i in 1 2 3 4 5 6; do q "insert into storage.objects (bucket_id, name) values ('speaking-answers', '$C/$H/$S/q1-take00$i.ogg')"; done
for i in 1 2 3 4 5 6; do
  as a5 "select save_exam('$H', '{\"q1\":\"$C/$H/$S/q1-take00$i.ogg\"}')" > "$OUT/r$i" 2>&1 &
done; wait
ok=$(grep -l '"status": "in_progress"' "$OUT"/r* | wc -l); no=$(grep -l 'already saved and cannot be changed' "$OUT"/r* | wc -l)
[ "$ok" -eq 1 ] && [ "$no" -eq 5 ] || { cat "$OUT"/r*; fail "saves: kept=$ok refused=$no"; }
echo "83r. six takes of one answer at once: the first is final"

# 83c. The browser is closed: the clock hands the test in, once, with what was saved.
q "update submissions set deadline_at = now() - interval '1 minute' where homework_id = '$H' and status = 'in_progress'"
for i in 1 2 3; do q "select app.close_expired_exams()" > "$OUT/c$i" & done; wait
[ "$(cat "$OUT"/c* | paste -sd+ - | bc)" = 1 ] || fail "closed more than once: $(cat "$OUT"/c*)"
[ "$(q "select status || ':' || (answers ? 'q1') || ':' || (select count(*) from assessment_jobs j where j.submission_id = s.id) from submissions s where homework_id = '$H' and student_id = '$S'")" = "submitted:true:1" ] || fail "not handed in with its answer and one job"
echo "83c. the deadline hands in a test whose browser is closed, once"

# 83z. Rollback restores the 0082 schema; re-apply.
R=${DB}_rb83
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 83 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0083_speaking_exam
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0083 does not apply"; }
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and (
  (p.proname in ('homework_exam', 'check_task_data', 'task_data_text', 'check_exam', 'exam_minutes', 'my_exam', 'finish_exam', 'exam_state', 'close_expired_exams', 'exam_estimate', 'ai_reservation', 'assessment_call_start')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))
  or (p.proname in ('start_exam', 'save_exam', 'child_exam_results', 'review_submission', 'create_custom_assignment', 'exam_opened') and has_function_privilege('anon', p.oid, 'execute')))")
[ -z "$open" ] || fail "functions are open: $open"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0082 schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0083 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "83z. rollback restores the 0082 schema exactly; re-apply works"
