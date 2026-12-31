#!/usr/bin/env bash
# 0104: a mock result keeps how many questions there were and which Reading it was; no band changes.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0104_practice_bands.sql; R=rollback/0104_practice_bands.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0104 behaviour"
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''71''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''72''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''74''); set role authenticated;'
\set as_jamy   'reset role; select tests.login(''77''); set role authenticated;'
\set as_server 'reset role; select tests.login(''''); set role service_role;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@sc.uz' from generate_series(71, 77) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000077');
insert into centers (name, slug) values ('Files', 'files-sc') returning id as c \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000071', 'owner', 'active', 'Owner') returning id as mw \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000072', 'mentor', 'active', 'Mentor') returning id as mm \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000074', 'student', 'active', 'Ali') returning id as ma \gset
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'IELTS', 'IE') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', :'mm', 'G', 10) returning id as g \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Ali', :'ma', 'active') returning id as ali \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'ali', :'g', 100000, 'active', tests.today() - 60);
\echo '104a. the test, the number of questions and the right answers stay with the band'
insert into library_tests (skill, title, level, status, course, sections, question_count, published_at) values ('reading', 'GT test', 'B2', 'published', 'ielts_general', (select jsonb_build_array(jsonb_build_object('id', 's1', 'title', 'P', 'passage', 'x', 'groups', '[]'::jsonb, 'questions', jsonb_agg(jsonb_build_object('id', 'q' || i, 'type', 'gap', 'prompt', 'x ___', 'max_words', 1) order by i))) from generate_series(1, 40) i), 40, now()) returning id as t \gset
insert into library_test_keys (test_id, answers) select :'t', jsonb_object_agg('q' || i, jsonb_build_object('accepted', jsonb_build_array('a'))) from generate_series(1, 40) i;
insert into mock_sessions (center_id, group_id, name, scheduled_at, modules, exam, status, reading_test_id) values (:'c', :'g', 'M', now(), '{reading,writing,speaking}', 'ielts', 'scheduled', :'t') returning id as m \gset
insert into mock_results (center_id, mock_session_id, student_id) values (:'c', :'m', :'ali') on conflict do nothing;
:as_ali
select start_mock_module(:'m', 'reading')->>'attempt_id' as a \gset
select submit_mock_module(:'a', (select jsonb_object_agg('q' || i, case when i <= 31 then 'a' else 'b' end) from generate_series(1, 40) i));
:as_mentor
select tests.assert((select (reading_raw, reading_total, reading_course, reading_band) = (31, 40, 'ielts_general', 6.0) from mock_result_scores where mock_session_id = :'m'), 'right answers, questions, test and band');
\echo '104b. General Training is counted on its own table; the message says it is a practice band'
:as_super
update mock_results set writing_band = 6, speaking_band = 6, released_at = now(), status = 'completed' where mock_session_id = :'m';
select tests.assert((select count(*) > 0 from notifications where body like '%practice band%not an official IELTS result%' and center_id = :'c') and not exists (select 1 from notifications where body like '%overall band%' and center_id = :'c'), 'the message');
select tests.assert((select app.objective_band('reading', 'ielts_academic', 31, 40) = 7.0 and app.objective_band('reading', 'ielts_general', 31, 40) = 6.0), 'two tables');
SQL

# ---- the way back, and forward again
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); back_later; q -1 -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select reading_raw || ':' || reading_band from mock_results where reading_raw = 31")" = "31:6.0" ] || fail "a result changed on the way back"
q -1 -f "$M" >/dev/null || fail "forward again"; [ "$(q -c "select reading_total || ':' || reading_course from mock_results where reading_raw = 31")" = "40:ielts_general" ] || fail "earlier results are not filled in"; forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
echo "PASS 0104 practice bands"
