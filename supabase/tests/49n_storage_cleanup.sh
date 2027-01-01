#!/usr/bin/env bash
# 0105: unused uploads are found, waited for and removed; nothing that is used, now or in the past, ever is.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0105_storage_cleanup.sql; R=rollback/0105_storage_cleanup.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0105 behaviour"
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
\echo '105a. every kind of use keeps a file: homework, draft, answer, earlier attempt, AI result, material'
create function pg_temp.f(b text, n text, days int) returns void language sql as $$ insert into storage.objects (bucket_id, name, created_at) values (b, n, now() - make_interval(days => days)) $$;
select :'c' || '/' as p, gen_random_uuid() as hwx \gset
\set sp :c '/' :hwx '/' :ali '/'
select pg_temp.f('homework-files', :'p' || n, 400) from unnest(array['used.png', 'draft.png', 'old.png', 'lost.png', 'soon.png']) n;
select pg_temp.f('homework-files', :'p' || 'new.png', 5);
select pg_temp.f('listening-audio', :'p' || n, 400) from unnest(array['used.mp3', 'lost.mp3']) n;
select pg_temp.f('speaking-answers', :'sp' || n, 400) from unnest(array['now-abcdef1.webm', 'before-abcdef1.webm', 'judged-abcdef1.webm', 'take-abcdef1.webm']) n;
select pg_temp.f('learning-materials', :'p' || n, 400) from unnest(array['used.pdf', 'lost.pdf']) n;
select pg_temp.f('library-audio', 'tests/x/none.mp3', 400);
alter table assignments disable trigger user; alter table submissions disable trigger user;
insert into assignments (center_id, title, skill, course, level, source, status, created_by, approved_by, approved_at, content) values (:'c', 'H', 'listening', 'ielts_academic', 'B1', 'upload', 'approved', :'mm', :'mw', now(),
  jsonb_build_object('audio_path', :'p' || 'used.mp3', 'questions', jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'mc', 'image', jsonb_build_object('path', :'p' || 'used.png'))))) returning id as asg \gset
insert into homework (center_id, assignment_id, group_id, assigned_by, assigned_at, due_at, withdrawn_at, withdrawn_by) values (:'c', :'asg', :'g', :'mm', now() - interval '400 days', now() - interval '1 year', now(), :'mm') returning id as hw \gset
insert into submissions (center_id, homework_id, student_id, status, answers) values (:'c', :'hw', :'ali', 'reviewed', jsonb_build_object('q1', :'sp' || 'now-abcdef1.webm')) on conflict (homework_id, student_id) do update set answers = excluded.answers returning id as sub \gset
alter table assignments enable trigger user; alter table submissions enable trigger user;
insert into assignment_drafts (center_id, created_by, source, body) values (:'c', :'mm', 'upload', jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', :'p' || 'draft.png'))));
insert into submission_attempts (center_id, submission_id, attempt, answers, return_note, returned_by) values (:'c', :'sub', 1, jsonb_build_object('q1', :'sp' || 'before-abcdef1.webm'), 'Again', :'mm');
insert into submission_assessments (center_id, submission_id, version, source, answers_hash, items) values (:'c', :'sub', 1, 'mentor', 'h', jsonb_build_object('q1', jsonb_build_object('audio', :'sp' || 'judged-abcdef1.webm')));
insert into learning_units (center_id, group_id, title, position, created_by) values (:'c', :'g', 'Unit one', 1, :'mm') returning id as un \gset
insert into learning_materials (center_id, unit_id, position, title, kind, file_path, file_name, created_by) values (:'c', :'un', 1, 'Mat one', 'file', :'p' || 'used.pdf', 'used.pdf', :'mm');
:as_server
select tests.assert(storage_cleanup_find() = 6, 'six are unused and old');
:as_super
select tests.assert((select array_agg(replace(replace(name, :'sp', ''), :'p', '') order by name) from storage_cleanup where center_id = :'c') @> array['lost.png', 'old.png', 'soon.png', 'lost.mp3', 'take-abcdef1.webm', 'lost.pdf'], 'which');
select tests.assert(not exists (select 1 from storage_cleanup where bucket = 'library-audio' or name like '%used%' or name like '%new.png' or name like '%draft%' or name like '%now-%' or name like '%before-%' or name like '%judged-%'), 'used, new or Jamy''s own');
\echo '105b. nothing is given out while deleting is off, nor before the waiting time'
update storage_cleanup set found_at = now() - interval '8 days' where name not like '%soon.png';
:as_server
select tests.assert((select count(*) from storage_cleanup_due()) = 0, 'off by default');
:as_owner
select tests.expect_fail('select set_storage_cleanup(true)');
select tests.expect_fail('select platform_storage_cleanup()');
select tests.expect_fail('select * from storage_cleanup_due()', 'permission denied');
select tests.expect_fail('select * from storage_cleanup', 'permission denied');
:as_jamy
select set_storage_cleanup(true);
\echo '105c. a file used again leaves the list; one being removed can''t be used'
:as_super
update assignment_drafts set body = jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', :'p' || 'old.png'))) where center_id = :'c';
select tests.assert(not exists (select 1 from storage_cleanup where name = :'p' || 'old.png'), 'used again');
-- a use that no guard saw is still found by the second look
alter table learning_materials disable trigger user;
insert into learning_materials (center_id, unit_id, position, title, kind, file_path, file_name, created_by) values (:'c', :'un', 2, 'Mat two', 'file', :'p' || 'lost.pdf', 'lost.pdf', :'mm');
alter table learning_materials enable trigger user;
:as_server
create temp table due as select * from storage_cleanup_due();
select tests.assert((select array_agg(bucket order by bucket) from due) = array['homework-files', 'listening-audio', 'speaking-answers'], 'three are given out');
select tests.assert((select count(*) from storage_cleanup_due()) = 0, 'not twice');
:as_super
select tests.assert(not exists (select 1 from storage_cleanup where name = :'p' || 'lost.pdf'), 'the second look');
select tests.expect_fail(format('update assignment_drafts set body = %L where center_id = %L', jsonb_build_object('files', :'p' || 'lost.png'), :'c'), 'A file was not found');
\echo '105d. only what is really gone counts as deleted'
:as_server
select tests.assert(storage_cleanup_done((select array_agg(id) from due)) = 0, 'still there');
:as_super
delete from storage.objects o using due d where o.bucket_id = d.bucket and o.name = d.name and d.bucket <> 'listening-audio';
:as_server
select tests.assert(storage_cleanup_done((select array_agg(id) from due)) = 2, 'two are gone');
:as_super
update storage_cleanup set tried_at = now() - interval '2 hours' where status = 'deleting';
:as_server
select tests.assert((select count(*) from storage_cleanup_due() where bucket = 'listening-audio') = 1, 'the third is tried again');
:as_jamy
select tests.assert((select r->>'delete_on' = 'true' and jsonb_array_length(r->'buckets') >= 3 and r::text not like '%' || :'ali' || '%' from platform_storage_cleanup() r), 'the list for Jamy, without paths');
\echo '105e. every column that can hold a path is looked at'
:as_super
select tests.assert(not exists (
  select 1 from information_schema.columns k join pg_class t on t.relname = k.table_name and t.relnamespace = 'public'::regnamespace and t.relkind = 'r'
   where k.table_schema = 'public' and (k.data_type in ('jsonb', 'json') or k.column_name ~ '(path|url)s?$' or k.column_name ~ '(file|audio|image)$')
     and strpos(pg_get_functiondef('app.file_in_use(text,text)'::regprocedure) || pg_get_functiondef('app.audio_run_file(text)'::regprocedure), 'public.' || k.table_name || ' ') = 0
     and k.table_name || '.' || k.column_name not in (  -- never a path of an upload (looked at one by one)
       'audit_log.new_data', 'audit_log.old_data', 'centers.coin_rules', 'enrollment_fee_changes.repriced', 'library_answer_keys.answers', 'library_import_batches.report',
       'library_test_keys.answers', 'library_test_keys.transcripts', 'library_set_keys.answers', 'library_set_keys.staff_notes', 'live_links.url', 'notifications.data', 'payslips.groups', 'payslips.rule', 'speaking_audio_purges.paths', 'storage_cleanup.name')),
  'a new column can hold a path: add it to app.file_in_use');
SQL

# ---- the way back, and forward again
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); back_later; q -1 -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select to_regclass('public.storage_cleanup') is null")" = t ] || fail "the list is still there"
q -1 -f "$M" >/dev/null || fail "forward again"; forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
echo "PASS 0105 storage cleanup"
