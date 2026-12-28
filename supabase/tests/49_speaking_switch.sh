#!/usr/bin/env bash
# 0091: AI marking of speaking is off until a Jamy admin switches it on: no
# job, no request, no paid call; the mentor's own mark works throughout.
# Runs on its own copy of the database section 10 left behind ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through supabase/tests/run.sh}
M=0091_speaking_ai_switch
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0091 behaviour"
\set QUIET on
\o /dev/null
\set as_acad    'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''a4''); set role authenticated;'
\set as_owner   'reset role; select tests.login(''a1''); set role authenticated;'
\set as_student 'reset role; select tests.login(''a5''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_jamy    'reset role; select tests.login(''d1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_server  'reset role; select tests.login(''''); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
delete from active_roles;
select id as c from centers where slug = 'alpha' \gset
select id as g from groups where name = 'AI group' \gset
select s.id as st from students s join memberships m on m.id = s.membership_id where m.user_id::text like '%a5' \gset
select version as ver from assessment_engines where is_current \gset
update assessment_jobs set status = 'cancelled', finished_at = now() where status in ('pending', 'processing');
update centers set assessment_enabled = true, assessment_policy = 'mentor_approval' where id = :'c';
insert into center_ai_limits (center_id, plan_code) values (:'c', 'full') on conflict (center_id) do nothing;
update center_ai_limits set plan_code = 'full', features = '{assessment,generate,extract,audio}', assessments_per_day = 500, assessments_per_month = 5000, monthly_budget_usd = null, no_budget_cap = true, valid_until = null where center_id = :'c';
update app.ai_total set cap_usd = 1000, speaking_on = default;   -- section 10 had switched it on
:as_acad
select create_custom_assignment(:'c', 'Say it', 'speaking', 'B1', 'upload', null, '[{"id":"s1","type":"speak","prompt":"Your town","task":"speaking_p1"},{"id":"w1","type":"open","prompt":"Your home","task":"writing_t2"}]', '{}') as sa \gset
select create_custom_assignment(:'c', 'Write it', 'writing', 'B1', 'upload', null, '[{"id":"w1","type":"open","prompt":"Your home","task":"writing_t2"}]', '{}') as wa \gset
create function pg_temp.dummy() returns int language sql as 'select 1';
:as_mentor
select assign_homework(:'sa', :'g', now() + interval '1 day') as h1 \gset
select assign_homework(:'sa', :'g', now() + interval '1 day') as h2 \gset
select assign_homework(:'sa', :'g', now() + interval '1 day') as h3 \gset
select assign_homework(:'sa', :'g', now() + interval '1 day') as h4 \gset
select assign_homework(:'wa', :'g', now() + interval '1 day') as hw \gset
:as_super
insert into storage.objects (bucket_id, name) select 'speaking-answers', format('%s/%s/%s/s1-take0001.ogg', :'c', h, :'st') from unnest(array[:'h1', :'h2', :'h3', :'h4']) h;

\echo '91a. off: nothing is queued for a recording; writing is as before; the mentor marks'
:as_student
select tests.assert(not speaking_ai_on(), 'starts off');
select save_submission(:'h1', jsonb_build_object('s1', format('%s/%s/%s/s1-take0001.ogg', :'c', :'h1', :'st'), 'w1', 'My home is small.'), true);
select save_submission(:'hw', '{"w1":"My home is small."}', true);
select tests.assert(my_homework_result(:'h1')->>'assessment_state' = 'teacher', 'the student is told a teacher marks it');
:as_super
select id as s1 from submissions where homework_id = :'h1' and student_id = :'st' \gset
select id as sw from submissions where homework_id = :'hw' and student_id = :'st' \gset
select tests.expect_count(format('select * from assessment_jobs where submission_id = %L', :'s1'), 0);
select tests.expect_count(format('select * from assessment_jobs where submission_id = %L', :'sw'), 1);
:as_mentor
select tests.expect_fail(format('select request_assessment(%L)', :'s1'), 'AI does not mark speaking yet');
select tests.expect_fail(format('select retry_assessment(%L)', :'s1'), 'AI does not mark speaking yet');
select tests.expect_fail(format('select review_submission(%L, 72, null, 6.5)', :'s1'), 'all three parts');   -- Part 1 alone is practice (0101)
select review_submission(:'s1', 72, 'Good answer.');
:as_student
select tests.assert((select r->>'score' = '72.00' or (r->>'score')::numeric = 72 from my_homework_result(:'h1') r), 'the mentor''s mark arrives');
select tests.assert(my_homework_result(:'h1')->'assessment'->>'band' is null, 'and no band for a part of Speaking');

\echo '91b. a job made some other way is stopped before it pays'
:as_student
select save_submission(:'h2', jsonb_build_object('s1', format('%s/%s/%s/s1-take0001.ogg', :'c', :'h2', :'st')), true);
:as_super
update assessment_jobs set run_after = now() + interval '1 day' where status = 'pending';
select id as s2 from submissions where homework_id = :'h2' and student_id = :'st' \gset
insert into assessment_jobs (center_id, submission_id, input_hash) select :'c', :'s2', md5(answers::text) from submissions where id = :'s2' returning id as j2 \gset
:as_server
select job as j, token as t from assessment_claim('x/y', true, 1, 240, array[:'ver']) \gset
select tests.assert(:'j' = :'j2', 'claimed');
select tests.assert(assessment_call_start(:'j', :'t', 's1', 'x/y', 4000, 3000, true, 1000) = '{"ok": false, "reason": "stale"}', 'no call');
:as_super
select tests.assert((select status = 'cancelled' and last_error = 'speaking_off' and lease_token is null from assessment_jobs where id = :'j2'), 'stopped');
select tests.expect_count(format('select * from ai_requests where job_id = %L', :'j2'), 0);

\echo '91c. who may switch it, and what happens'
:as_owner   select tests.expect_fail('select set_speaking_ai(true, ''because I want it'')', 'forbidden');
:as_mentor  select tests.expect_fail('select set_speaking_ai(true, ''because I want it'')', 'forbidden');
:as_other   select tests.expect_fail('select set_speaking_ai(false, ''because I want it'')', 'forbidden');
:as_anon    select tests.expect_fail('select set_speaking_ai(true, ''because I want it'')', 'permission denied'); select tests.expect_fail('select speaking_ai_on()', 'permission denied');
:as_server  select tests.expect_fail('select set_speaking_ai(true, ''because I want it'')', 'permission denied');
:as_jamy
select tests.expect_fail('select set_speaking_ai(true, '''')', 'what shows that');
select tests.expect_fail('select set_speaking_ai(null, ''a long enough reason'')', 'what shows that');
select tests.assert(ai_total()->>'speaking_on' = 'false', 'shown on the page');
select set_ai_total(1000, 'total');
select tests.assert(not speaking_ai_on(), 'saving the limits does not switch it');
select set_speaking_ai(true, 'Calibration report of 10 January, 50 recordings');
:as_student
select save_submission(:'h3', jsonb_build_object('s1', format('%s/%s/%s/s1-take0001.ogg', :'c', :'h3', :'st')), true);
:as_super
select id as s3 from submissions where homework_id = :'h3' and student_id = :'st' \gset
select tests.expect_count(format('select * from assessment_jobs where submission_id = %L and status = ''pending''', :'s3'), 1);
:as_mentor
select tests.assert(request_assessment(:'s2')->>'state' = 'queued', 'and older work can be asked for');
:as_jamy
select tests.assert(set_speaking_ai(false, 'Marks were too high last week') = 2, 'off again: what waits is stopped');
:as_super
select tests.assert(not exists (select 1 from assessment_jobs j where j.status = 'pending' and app.has_spoken_answer(j.submission_id)), 'nothing spoken waits');
select tests.assert((select status = 'pending' from assessment_jobs where submission_id = :'sw'), 'writing still does');
select tests.assert((select count(*) = 2 and bool_and(new_data ? 'reason') from audit_log where action = 'speaking_ai'), 'both changes are recorded');

\echo '91d. prices: Azure has only ours; a reservation is never under the list price'
select tests.assert(app.ai_cost('azure/speech-pronunciation', 3840, 0, 0, 3840, now()) between 0.0433 and 0.0434, 'two minutes of Azure');
select tests.assert(app.ai_reservation('assessment', 'azure/speech-pronunciation', 9600, 1, 0.05, false, 9600) between 0.108 and 0.109, 'five minutes');
select tests.assert(app.ai_reservation('assessment', 'openai/gpt-6.1-sol', 6000, 3024, 0.05, true) = 0.05, 'an essay with the dearest candidate');
select tests.assert((select count(*) = 9 and bool_and(source like '0091:%') from ai_model_prices where source like '0091:%'), 'nine rows');
SQL
echo "91a-91d. speaking with mentors, stopped jobs, the switch, prices"

# 91e. Existing spoken jobs are stopped by the migration; rollback restores the schema exactly; re-apply.
R=${DB}_rb; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 91 ] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$R" -f "$OUT/base.sql" >/dev/null 2>"$OUT/base.err" || { tail -5 "$OUT/base.err"; fail "0001-0090 do not apply"; }
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
step() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$1" >/dev/null 2>"$OUT/err" || { cat "$OUT/err"; fail "$2"; }; }
step migrations/$M.sql "0091 does not apply"
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app'
  and p.proname in ('speaking_ai_on', 'has_spoken_answer', 'stop_spoken_jobs') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
[ -z "$open" ] || fail "internal functions are open: $open"
step rollback/$M.down.sql "the rollback does not run"
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0090 schema"; fi
[ "$(psql -qtA -d "$R" -c "select count(*) from ai_model_prices where source like '0091:%'")" = 0 ] || fail "prices stay"
step migrations/$M.sql "re-applying 0091 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "91e. rollback restores the 0090 schema exactly; re-apply works"
