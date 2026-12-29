#!/usr/bin/env bash
# 0110: pictures, documents and recordings of Library sets: who stores and opens them, that a check stores nothing, that homework keeps
# the file it was set with, and that a centre cannot take a Library file it has no work with.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0110_library_files.sql; R=rollback/0110_library_files.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }
command -v node >/dev/null || { echo "110. SKIPPED: needs Node 22+"; exit 0; }
node --no-warnings tests/library_set_entries.mjs "$OUT"

F=$OUT psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0110 behaviour"
\set QUIET on
\o /dev/null
\set as_mentor 'reset role; select tests.login(''72''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''74''); set role authenticated;'
\set as_bek    'reset role; select tests.login(''75''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''76''); set role authenticated;'
\set as_far    'reset role; select tests.login(''78''); set role authenticated;'
\set as_jamy   'reset role; select tests.login(''79''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@lf.uz' from generate_series(71, 79) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000079');
insert into centers (name, slug, assessment_enabled) values ('Files', 'files-lf', false) returning id as c \gset
insert into centers (name, slug, assessment_enabled) values ('Far', 'far-lf', false) returning id as c2 \gset
create temp table m as with x as (insert into memberships (center_id, user_id, role, status, full_name)
  select case when u = 78 then :'c2' else :'c' end::uuid, ('00000000-0000-0000-0000-0000000000' || u)::uuid, r::member_role, 'active', r || u from (values (72, 'mentor'), (74, 'student'), (75, 'student'), (76, 'parent'), (78, 'academic_manager')) v(u, r) returning id, full_name) select * from x;
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'E', 'E') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) select :'c', :'b', :'co', id, 'G1', 10 from m where full_name = 'mentor72' returning id as g \gset
insert into students (center_id, full_name, membership_id, status) select :'c', full_name, id, 'active' from m where full_name ~ 'student';
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) select :'c', id, :'g', 100000, 'active', current_date - 60 from students where center_id = :'c';
select id as ali from students where center_id = :'c' and full_name = 'student74' \gset
\set files `cat "$F/with_files.json"`
\set files2 `cat "$F/files2.json"`
\set paths `cat "$F/paths.json"`
\set bad `cat "$F/bad_files.json"`
create function tests.run110(p jsonb, p_dry boolean default false) returns jsonb language sql as $$ select public.import_library_batch(gen_random_uuid(), p, p_dry) $$;
create function tests.set_id(p text) returns uuid language sql as $$ select md5('jamy-library/' || p)::uuid $$;
create function tests.opens(p text) returns boolean language sql as $$ select exists (select 1 from storage.objects where name = p and bucket_id in ('library-files', 'library-audio')) $$;
create temp table f as select p, case when p like 'sets/%' then 'library-audio' else 'library-files' end as bucket from jsonb_array_elements_text(:'paths'::jsonb) p; grant select on f to public;
\set plan library/00000000-0000-4000-8000-000000000001.png
\set map library/00000000-0000-4000-8000-000000000002.jpg
\set pdf library/00000000-0000-4000-8000-000000000003.pdf
\set talk sets/00000000-0000-4000-8000-000000000005.m4a
\set talk2 sets/00000000-0000-4000-8000-000000000006.mp3
\set chart library/00000000-0000-4000-8000-000000000007.webp

\echo '110a. only Jamy stores files, only under the names the Library uses'
select tests.assert((select not public and file_size_limit = 26214400 from storage.buckets where id = 'library-files') and (select not public from storage.buckets where id = 'library-audio'), 'private');
do $do$ declare w text; begin
  foreach w in array array['72', '74', '76', '78'] loop perform tests.login(w); set local role authenticated;
    perform tests.expect_fail('insert into storage.objects (bucket_id, name) select bucket, p from f where p like ''library/%'' limit 1', 'row-level security');
    perform tests.expect_fail('insert into storage.objects (bucket_id, name) select bucket, p from f where p like ''sets/%'' limit 1', 'row-level security'); reset role; end loop;
end $do$;
:as_jamy
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''library-files'', %L)', x), 'row-level security') from unnest(array['x.png', 'library/x.png', replace(:'plan', '.png', '.svg'), replace(:'plan', '.png', '.html'), 'sets/' || :'plan', :'c' || '/' || gen_random_uuid() || '.png']) x;

\echo '110b. a check stores nothing and does not ask for the files; an import without them is refused as a whole'
select tests.assert(r->>'outcome' = 'refused' and r->'report'->0->'errors'->>0 ~ (x->>2), (x->>0) || ': ' || r::text) from (select x, tests.run110(jsonb_build_array(x->1)) r from jsonb_array_elements(:'bad'::jsonb) x) y;
select tests.assert(tests.run110(:'files', true)->>'outcome' = 'checked', 'check: ' || tests.run110(:'files', true)::text);
select tests.expect_fail(format('select tests.run110(%L)', :'files'), 'A file was not found');
select tests.expect_count('select * from library_sets', 0);
insert into storage.objects (bucket_id, name) select bucket, p from f where p <> :'talk2';
select tests.assert(tests.run110(:'files')->>'outcome' = 'imported', 'imported');
select tests.assert((select content->>'library_audio' = :'talk' and content->'groups'->0->'image'->>'path' = :'plan' from library_sets where id = tests.set_id('section-b1-061')), 'the places are kept');
select tests.assert((select jsonb_array_length(content->'files') = 3 from library_sets where id = tests.set_id('mixed-a2-063')), 'documents');

\echo '110c. drafts are Jamy''s alone; staff open what is published; students only what their homework uses'
:as_mentor select tests.assert(not tests.opens(p), 'draft ' || p) from f;
:as_jamy   select tests.assert(tests.opens(p), 'jamy ' || p) from f where p <> :'talk2';
           delete from storage.objects where name in (:'plan', :'talk'); select tests.assert(tests.opens(:'plan') and tests.opens(:'talk'), 'a used file cannot be deleted');
           select review_library_import(external_id, library_review_state(external_id)->>'fingerprint') from library_imports where set_id is not null;
           select set_library_set_status(set_id, 'published') from library_imports where set_id is not null;
           select tests.assert((select count(*) = 4 from library_sets where status = 'published'), 'listening with its recording can be published');
:as_mentor select tests.assert(tests.opens(p), 'published ' || p) from f where p <> :'talk2';
:as_far    select tests.assert(tests.opens(:'plan') and tests.opens(:'talk'), 'staff of every centre, before setting it');
:as_ali    select tests.assert(not tests.opens(p), 'student before ' || p) from f;
:as_parent select tests.assert(not tests.opens(p), 'parent ' || p) from f;
:as_mentor
select assign_library_set(:'c', tests.set_id('section-b1-061'), :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as h1 \gset
select assign_library_set(:'c', tests.set_id('writing-c1-062'), :'g', now() + interval '1 day') as h2 \gset
select assign_library_set(:'c', tests.set_id('mixed-a2-063'), :'g', now() + interval '1 day') as h3 \gset
select assign_library_set(:'c', tests.set_id('speaking-a1-064'), :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as h4 \gset
select tests.assert((select count(*) = 7 from assignment_files where center_id = :'c' and app.library_file(path)), 'which work uses which file');
:as_ali    select tests.assert(tests.opens(:'talk') and tests.opens(:'plan') and tests.opens(:'map') and tests.opens(:'pdf'), 'the student of the homework');
           select tests.assert(not tests.opens(:'chart'), 'a timed test: not before the start'); select start_exam(:'h2'); select tests.assert(tests.opens(:'chart'), 'after it');
:as_bek    select tests.assert(not tests.opens(:'talk') and tests.opens(:'map'), 'another student: only work for the whole group');
:as_parent select tests.assert(not tests.opens(p), 'parent after ' || p) from f;
:as_ali    select save_submission(:'h1', (select jsonb_object_agg(k, coalesce(v->'answer', v->'accepted'->0)) from jsonb_each(:'files'::jsonb->0->'answers') y(k, v)), true);
:as_super  select tests.assert((select score = 100 from submissions s where homework_id = :'h1' and student_id = :'ali'), 'marked as ever');

\echo '110d. a centre cannot take a Library file; in a copy of work it was given it can'
:as_far    select tests.expect_fail(format('select create_custom_assignment(p_center => %L, p_title => ''Taken'', p_skill => ''writing'', p_level => ''B1'', p_source => ''upload'', p_passage => null, p_questions => %L, p_answers => ''{}'')', :'c2', jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'open', 'prompt', 'Write about this.', 'image', jsonb_build_object('path', :'map')))), 'A file was not found');
:as_mentor select create_custom_assignment(p_center => :'c', p_title => 'Our own copy', p_skill => 'writing', p_level => 'B1', p_source => 'upload', p_passage => null, p_questions => jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'open', 'prompt', 'Write about this.', 'image', jsonb_build_object('path', :'map'))), p_answers => '{}');

\echo '110e. another recording: the next homework has it, the old one keeps its own; what nobody uses can go'
:as_jamy   select set_library_set_status(tests.set_id('section-b1-061'), 'draft');
           insert into storage.objects (bucket_id, name) values ('library-audio', :'talk2');
           select tests.assert(r->>'outcome' = 'imported' and r->'dropped_audio' = jsonb_build_array(jsonb_build_object('bucket', 'library-audio', 'path', :'talk')), r::text) from (select tests.run110(:'files2') r) x;
           delete from storage.objects where name = :'talk'; select tests.assert(tests.opens(:'talk'), 'homework still plays it');
           select review_library_import('section-b1-061', library_review_state('section-b1-061')->>'fingerprint'); select set_library_set_status(tests.set_id('section-b1-061'), 'published');
:as_mentor select assign_library_set(:'c', tests.set_id('section-b1-061'), :'g', now() + interval '1 day') as h5 \gset
:as_ali    select tests.assert((select a.content->>'library_audio' = :'talk' from homework h join assignments a on a.id = h.assignment_id where h.id = :'h1') and tests.opens(:'talk') and tests.opens(:'talk2'), 'each its own');
:as_jamy   select set_library_set_status(tests.set_id('mixed-a2-063'), 'hidden');
:as_far    select tests.assert(not tests.opens(:'pdf'), 'hidden: no longer for other centres');
:as_ali    select tests.assert(tests.opens(:'pdf'), 'hidden: homework keeps its files');
:as_super  select tests.assert(app.file_in_use('library-files', p) or app.file_in_use('library-audio', p), 'storage cleanup knows ' || p) from f;
SQL

sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
files() { q -c "select md5(string_agg(assignment_id::text || path, '' order by assignment_id, path)) from assignment_files where assignment_id in (select id from assignments where library_set_id is not null)"; }
S1=$(sig); A=$(files); back_later
q -1 -f "$R" >"$OUT/log" 2>&1 && fail "went back over the files"; grep -q "Library sets use files" "$OUT/log" || fail "another reason: $(cat "$OUT/log")"
q -1 -c "set jamy.sets_exported = 'yes'" -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select not exists (select 1 from pg_policies where policyname like 'library_files_%') and to_regprocedure('app.library_file(text)') is null")" = t ] || fail "not rolled back"
q -1 -f "$M" >/dev/null || fail "forward again"; forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"; [ "$A" = "$(files)" ] || fail "homework lost its files on the way"
echo "PASS 0110 library files"
