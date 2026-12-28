#!/usr/bin/env bash
# 0092: follow-up questions in a speaking test (where they may stand, the
# author's spare, the AI's one try, limits, who may do what, what is marked),
# the examiner's recordings, and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through supabase/tests/run.sh}
M=0092_speaking_examiner
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0092 behaviour"
\set QUIET on
\o /dev/null
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_student2 'reset role; select tests.login(''a7''); set role authenticated;'
\set as_other    'reset role; select tests.login(''b1''); set role authenticated;'
\set as_jamy     'reset role; select tests.login(''d1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set as_server   'reset role; select tests.login(''''); set role service_role;'
\set as_super    'reset role; select tests.login('''');'
:as_super
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
delete from active_roles;
select id as c from centers where slug = 'alpha' \gset
select id as cb from centers where slug = 'beta' \gset
select id as g from groups where name = 'AI group' \gset
select s.id as st from students s join memberships m on m.id = s.membership_id where m.user_id::text like '%a5' \gset
update assessment_jobs set status = 'cancelled', finished_at = now() where status in ('pending', 'processing');
update centers set assessment_enabled = true, assessment_policy = 'mentor_approval' where id = :'c';
insert into center_ai_limits (center_id, plan_code) values (:'c', 'full') on conflict (center_id) do nothing;
update center_ai_limits set plan_code = 'full', features = '{assessment,generate,extract,audio}', assessments_per_day = 500, assessments_per_month = 5000, monthly_budget_usd = null, no_budget_cap = true, valid_until = null where center_id = :'c';
update app.ai_total set cap_usd = 1000, speaking_on = true;
\set q '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"Do you cook?","max_seconds":45},{"id":"q2","type":"speak","task":"speaking_p2","prompt":"Describe a trip.","max_seconds":120},{"id":"q3","type":"speak","task":"speaking_p3","prompt":"Would you go again?","max_seconds":45,"followup":true},{"id":"q4","type":"speak","task":"speaking_p3","prompt":"Why do people travel?","max_seconds":90},{"id":"q5","type":"speak","task":"speaking_p3","prompt":"Can you give an example?","max_seconds":60,"followup":true}]'

\echo '92a. where a follow-up may stand'
:as_acad
create function pg_temp.bad(p_exam text, p_q jsonb, p_why text) returns void language plpgsql as $$ begin
  perform tests.expect_fail(format('select create_custom_assignment(%L, ''Bad test'', ''speaking'', ''B2'', ''upload'', null, %L, ''{}'', p_exam => %L)', (select id from centers where slug = 'alpha'), p_q, p_exam), p_why); end $$;
select pg_temp.bad(null, :'q', 'Only a speaking test');
select pg_temp.bad('speaking', jsonb_set(:'q', '{0,followup}', 'true'), 'A follow-up comes right after');
select pg_temp.bad('speaking', jsonb_set(:'q', '{3,followup}', 'true'), 'A follow-up comes right after');           -- two in a row, and no Part 3 question of its own
select pg_temp.bad('speaking', jsonb_set(:'q', '{2,followup}', '"yes"'), 'Only a speaking test');
:as_super select tests.assert(not app.speaking_is_whole(jsonb_build_object('questions', (:'q'::jsonb - 4) - 3)), 'without its own question Part 3 is missing');                             -- a follow-up is no Part 3
:as_acad
select create_custom_assignment(:'c', 'Examiner test', 'speaking', 'B2', 'upload', null, :'q', '{}', p_exam => 'speaking') as a \gset
select tests.assert((select content->'questions'->2->'followup' = 'true' and not content->'questions'->3 ? 'followup' from assignments where id = :'a'), 'kept');
:as_mentor
select assign_homework(:'a', :'g', now() + interval '1 day') as h \gset

\echo '92b. off: the spare, and nothing is paid'
:as_student
select start_exam(:'h');
\set p :c '/' :h '/' :st '/'
insert into storage.objects (bucket_id, name, owner) select 'speaking-answers', :'p' || x || '-take0001.webm', auth.uid() from unnest(array['q1', 'q2', 'q3', 'q4', 'q5']) x;
select save_exam(:'h', jsonb_build_object('q1', :'p' || 'q1-take0001.webm'));
select id as s from submissions where homework_id = :'h' and student_id = :'st' \gset
select tests.expect_fail(format('select claim_followup(%L, ''q3'', ''x/y'', 1000)', :'s'), 'permission denied');
select tests.expect_fail('select save_followup(1, ''Give me an easy one?'')', 'permission denied');
select tests.expect_fail(format('insert into submission_followups (center_id, submission_id, question_id, prompt) values (%L, %L, ''q3'', ''An easy one?'')', :'c', :'s'), 'permission denied');
select tests.expect_fail('select set_ai_followups(true, ''because I want it'')', 'forbidden');
:as_anon   select tests.expect_fail(format('select use_spare_question(%L, ''q3'')', :'h'), 'permission denied');
:as_other  select tests.expect_fail(format('select use_spare_question(%L, ''q3'')', :'h'), 'forbidden');
           select tests.expect_fail('select set_ai_followups(true, ''because I want it'')', 'forbidden');
:as_server
select count(*) as n0 from ai_requests \gset
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000)->>'state' = 'spare', 'off');
:as_jamy
select tests.expect_fail('select set_ai_followups(true, ''yes'')', 'Say in a sentence');
select set_ai_followups(true, '30 follow-ups read by two mentors, 28 good');
select tests.assert(ai_total()->>'followups_on' = 'true', 'on the page');
:as_server
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000)->>'state' = 'spare', 'Part 2 is not answered yet');
select tests.assert(claim_followup(:'s', 'q4', 'x/y', 1000)->>'state' = 'spare', 'not a place for one');
select tests.assert(claim_followup(gen_random_uuid(), 'q3', 'x/y', 1000)->>'state' = 'spare', 'no such work');
select tests.assert((select count(*) from ai_requests) = :n0 and not exists (select 1 from submission_followups), 'nothing registered');

\echo '92c. on: one paid try for a place, asked again free after a reload'
:as_student
select save_exam(:'h', jsonb_build_object('q2', :'p' || 'q2-take0001.webm'));
:as_super
update center_ai_limits set features = '{generate}' where center_id = :'c';
:as_server
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000)->>'state' = 'spare', 'not in the plan');
:as_super
update center_ai_limits set features = '{assessment,generate,extract,audio}', no_budget_cap = false, monthly_budget_usd = 0 where center_id = :'c';
:as_server
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000)->>'state' = 'spare', 'over the centre''s budget');
:as_super
update center_ai_limits set no_budget_cap = true, monthly_budget_usd = null where center_id = :'c';
update app.ai_total set cap_usd = app.ai_total_spent() + 0.01;
:as_server
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000)->>'state' = 'spare', 'over the overall limit');
select tests.assert(not exists (select 1 from submission_followups), 'none of these used the try');
:as_super
update app.ai_total set cap_usd = 1000;
:as_server
select claim_followup(:'s', 'q3', 'x/y', 1000) as r \gset
select tests.assert(:'r'::jsonb->>'state' = 'run' and :'r'::jsonb->>'path' = :'p' || 'q2-take0001.webm' and :'r'::jsonb->>'after' = 'Describe a trip.' and jsonb_array_length(:'r'::jsonb->'asked') = 5, 'the recording before it');
select tests.assert((select kind = 'speaking' and reserved_usd = round(0.05 + 125 * 32 * 7 / 1000000.0, 6) and center_id = :'c' and finished_at is null from ai_requests where id = (:'r'::jsonb->>'id')::bigint), 'reserved like marking the same recording');
select tests.assert(save_followup((:'r'::jsonb->>'id')::bigint, 'You said the train was late. How did you feel?'), 'saved');
select tests.assert(claim_followup(:'s', 'q3', 'x/y', 1000) = '{"state": "asked", "prompt": "You said the train was late. How did you feel?"}', 'the same one, free');
select tests.assert(not save_followup((:'r'::jsonb->>'id')::bigint, 'Another question?'), 'never replaced');
:as_student
select tests.assert((select q->>'prompt' like 'You said the train%' and q->>'asked' = 'ai' from (select start_exam(:'h')->'questions'->2 as q) x), 'a reload shows it');
select tests.assert(start_exam(:'h')->'questions'->3->>'prompt' = 'Why do people travel?', 'the others are as they were');
select tests.expect_count('select * from submission_followups', 1);
select save_exam(:'h', jsonb_build_object('q3', :'p' || 'q3-take0001.webm'));
select use_spare_question(:'h', 'q3');   -- too late: it is answered
select tests.assert(start_exam(:'h')->'questions'->2->>'asked' = 'ai', 'final once answered');
select save_exam(:'h', jsonb_build_object('q4', :'p' || 'q4-take0001.webm'));

\echo '92d. too slow: the spare was asked, and a late answer changes nothing'
:as_server
select claim_followup(:'s', 'q5', 'x/y', 1000) as r2 \gset
select tests.assert(:'r2'::jsonb->>'state' = 'run', 'runs');
select tests.assert(claim_followup(:'s', 'q5', 'x/y', 1000)->>'state' = 'spare', 'a second try is never paid');
:as_student
select use_spare_question(:'h', 'q5'); select use_spare_question(:'h', 'q5'); select use_spare_question(:'h', 'q4'); select use_spare_question(:'h', 'nope');
select tests.assert((select q->>'prompt' = 'Can you give an example?' and q->>'asked' = 'spare' from (select start_exam(:'h')->'questions'->4 as q) x), 'the author''s question');
:as_server
select tests.assert(not save_followup((:'r2'::jsonb->>'id')::bigint, 'Too late, is it not?'), 'refused');
select tests.assert((select count(*) from submission_followups) = 2, 'only the two places');
:as_student
select save_exam(:'h', jsonb_build_object('q5', :'p' || 'q5-take0001.webm'), true);
:as_server
select tests.assert(claim_followup(:'s', 'q5', 'x/y', 1000)->>'state' = 'spare', 'handed in');

\echo '92e. the question that was asked is the one that is marked, and shown to the right people'
:as_super
select tests.assert((select string_agg(prompt, '|' order by ord) from app.assessment_questions(:'s')) = 'Do you cook?|Describe a trip.|You said the train was late. How did you feel?|Why do people travel?|Can you give an example?', 'marked against what was asked');
:as_mentor   select tests.expect_count(format('select * from submission_followups where submission_id = %L', :'s'), 2);
:as_student2 select tests.expect_count('select * from submission_followups', 0);
:as_other    select tests.expect_count('select * from submission_followups', 0);
:as_anon     select tests.expect_fail('select * from submission_followups', 'permission denied');

\echo '92f. the examiner''s recordings: a centre''s own, written by the server'
:as_server
insert into examiner_clips (center_id, hash, path) values (:'c', repeat('a', 64), :'c' || '/' || repeat('a', 64) || '.mp3'), (:'cb', repeat('a', 64), :'cb' || '/' || repeat('a', 64) || '.mp3');
select tests.expect_fail(format('insert into examiner_clips (center_id, hash, path) values (%L, repeat(''b'', 64), %L)', :'c', :'cb' || '/' || repeat('b', 64) || '.mp3'), 'check constraint');
select tests.expect_fail(format('insert into examiner_clips (center_id, hash, path) values (%L, repeat(''a'', 64), %L)', :'c', :'c' || '/' || repeat('a', 64) || '.mp3'), 'duplicate key');
insert into storage.objects (bucket_id, name) values ('examiner-voice', :'c' || '/' || repeat('a', 64) || '.mp3');
:as_mentor   select tests.expect_count('select * from examiner_clips', 1); select tests.expect_count('select * from storage.objects where bucket_id = ''examiner-voice''', 0);
             select tests.expect_fail(format('insert into examiner_clips (center_id, hash, path) values (%L, repeat(''c'', 64), ''x'')', :'c'), 'permission denied');
             select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''examiner-voice'', %L)', :'c' || '/' || repeat('c', 64) || '.mp3'), 'row-level security');
:as_student  select tests.expect_count('select * from examiner_clips', 0); select tests.expect_count('select * from storage.objects where bucket_id = ''examiner-voice''', 0);
:as_anon     select tests.expect_fail('select * from examiner_clips', 'permission denied');
SQL
echo "92a-92f. follow-ups, the spare, limits, access, what is marked, the examiner's recordings"

# 92g. The rollback refuses to lose an answered AI question; restores the 0091 schema exactly; re-apply.
if psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f rollback/$M.down.sql >/dev/null 2>"$OUT/err"; then fail "the rollback dropped answered questions"; fi
grep -q 'students have answered' "$OUT/err" || { cat "$OUT/err"; fail "wrong refusal"; }
R=${DB}_rb; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 92 ] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$R" -f "$OUT/base.sql" >/dev/null 2>"$OUT/base.err" || { tail -5 "$OUT/base.err"; fail "0001-0091 do not apply"; }
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
step() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$1" >/dev/null 2>"$OUT/err" || { cat "$OUT/err"; fail "$2"; }; }
step migrations/$M.sql "0092 does not apply"; step rollback/$M.down.sql "the rollback does not run"
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0091 schema"; fi
step migrations/$M.sql "re-applying 0092 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "92g. the rollback keeps answered AI questions; restores the 0091 schema exactly; re-apply works"
