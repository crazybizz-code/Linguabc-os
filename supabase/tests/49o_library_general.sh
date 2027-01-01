#!/usr/bin/env bash
# 0106: an imported Reading test says which IELTS it is: stored, reviewed, set and marked as that, and never as the other one.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0106_library_general_training.sql; R=rollback/0106_library_general_training.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
if ! command -v node >/dev/null; then echo "0106 SKIPPED: needs Node 22+"; exit 0; fi
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }
node --no-warnings tests/library_entries.mjs "$OUT"

F=$OUT psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0106 behaviour"
\set QUIET on
\o /dev/null
\set as_acad  'reset role; select tests.login(''a3''); set role authenticated;'
\set as_jamy  'reset role; select tests.login(''d1''); set role authenticated;'
\set as_super 'reset role; select tests.login('''');'
:as_super
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
delete from active_roles;
select id as c from centers where slug = 'alpha' \gset
select id as g from groups where name = 'AI group' \gset
insert into center_library_access (center_id) values (:'c') on conflict do nothing;
\set general `cat "$F/general.json"`
\set twin `cat "$F/general_as_academic.json"`
\set academic `cat "$F/academic.json"`
\set r2 `cat "$F/r2.json"`
create function pg_temp.said(r jsonb) returns text language sql as $$ select (r->>'outcome') || ': ' || string_agg((x->>'action') || coalesce(' ' || (x->'errors'->>0), ''), ', ' order by o) from jsonb_array_elements(r->'report') with ordinality y(x, o) $$;
create function pg_temp.run(p jsonb, p_dry boolean default false, p_ok boolean default true) returns jsonb language sql as $$ select public.import_library_batch(gen_random_uuid(), p, p_dry, '[]', p_ok) $$;

\echo '106a. never guessed, and stored as the file says'
:as_jamy
select tests.assert(pg_temp.said(pg_temp.run(:'general'::jsonb #- '{0,course}')) ~ 'refused Say which IELTS', 'no course: refused');
select tests.assert(pg_temp.said(pg_temp.run(jsonb_set(:'general', '{0,course}', 'null'))) ~ 'refused Say which IELTS', 'null: refused');
select pg_temp.run(:'general'::jsonb || :'academic'::jsonb) as r \gset
select tests.assert(pg_temp.said(:'r') = 'imported: create, create', pg_temp.said(:'r'));
select tests.assert(:'r'::jsonb->'report'->0->>'course' = 'ielts_general' and :'r'::jsonb->'report'->1->>'course' = 'ielts_academic', 'the report says it');
select test_id as gt from library_imports where external_id = 'reading-mock-02' \gset
select test_id as ac from library_imports where external_id = 'reading-mock-01' \gset
select tests.assert((select string_agg(course, ' ' order by id = :'gt' desc) from library_tests where id in (:'gt', :'ac')) = 'ielts_general ielts_academic', 'stored');
select tests.assert(pg_temp.said(pg_temp.run(:'general'::jsonb || :'academic'::jsonb)) = 'imported: unchanged, unchanged', 'the same files again');

\echo '106b. the same test as the other kind is found, also when the similar texts were accepted'
select tests.assert(pg_temp.said(pg_temp.run(:'twin')) ~ 'refused The same content was imported as reading-mock-02', pg_temp.said(pg_temp.run(:'twin')));
select tests.assert(pg_temp.said(pg_temp.run(jsonb_set(jsonb_set(:'academic', '{0,course}', '"ielts_general"'), '{0,external_id}', '"reading-mock-04"'))) ~ 'refused The same content was imported as reading-mock-01', 'and the other way round');
select tests.assert(pg_temp.said(pg_temp.run(jsonb_set(:'academic', '{0,course}', '"ielts_general"'))) ~ 'refused The content changed. Give it a revision above 1', 'another kind is a change');

\echo '106c. a review counts for the kind that was seen'
select library_review_state('reading-mock-01')->>'fingerprint' as fp \gset
select review_library_import('reading-mock-01', :'fp');
create function pg_temp.kind(p uuid, p_course text) returns void language sql as $$
  select public.save_library_test(t.id, t.skill, t.title, t.level, t.sections, k.answers, k.transcripts, p_course) from public.library_tests t join public.library_test_keys k on k.test_id = t.id where t.id = p $$;
select pg_temp.kind(:'ac', 'ielts_general');
select tests.assert((library_review_state('reading-mock-01')->>'reviewed') = 'false' and (library_review_state('reading-mock-01')->>'edited') = 'true', 'changed after the review');
select tests.expect_fail(format('select set_library_test_status(%L, ''published'')', :'ac'), 'Review it again');
select tests.expect_fail(format('select review_library_import(''reading-mock-01'', %L)', :'fp'), 'changed while you were reading');
select pg_temp.kind(:'ac', 'ielts_academic');
select tests.assert((library_review_state('reading-mock-01')->>'reviewed')::boolean and not (library_review_state('reading-mock-01')->>'edited')::boolean, 'and back');
select review_library_import('reading-mock-02', library_review_state('reading-mock-02')->>'fingerprint');
select set_library_test_status(:'gt', 'published'); select set_library_test_status(:'ac', 'published');

\echo '106d. homework, whole or one section, is of that kind; the marks go through its own table'
:as_acad
select assign_library_test(:'c', :'gt', null, :'g', now() + interval '1 day') as h1 \gset
select assign_library_test(:'c', :'gt', 's1', :'g', now() + interval '1 day') as h2 \gset
select assign_library_test(:'c', :'ac', null, :'g', now() + interval '1 day') as h3 \gset
:as_super
select tests.assert((select string_agg(a.course, ' ' order by array_position(array[:'h1', :'h2', :'h3']::uuid[], h.id)) from homework h join assignments a on a.id = h.assignment_id where h.id in (:'h1', :'h2', :'h3')) = 'ielts_general ielts_general ielts_academic', 'the kind goes along');
-- 30 of 40 right in both
insert into submissions (center_id, homework_id, student_id, status, submitted_at, answers)
select h.center_id, h.id, (select student_id from enrollments where group_id = :'g' order by id limit 1), 'submitted', now(),
       (select jsonb_object_agg(e.key, coalesce(e.value->'answer', e.value->'accepted'->0)) from jsonb_each(k.answers) e where substr(e.key, 2)::int <= 30)
  from homework h join assignment_keys k on k.assignment_id = h.assignment_id where h.id in (:'h1', :'h3')
on conflict (homework_id, student_id) do update set status = 'submitted', submitted_at = now(), answers = excluded.answers;
select tests.assert((select string_agg((r->>'raw') || '/' || (r->>'total') || ' ' || (r->>'band'), ', ' order by s.homework_id = :'h1' desc) from submissions s, app.test_result(s.id) r where s.homework_id in (:'h1', :'h3') and s.status = 'submitted' and s.answers <> '{}') = '30/40 6.0, 30/40 7.0', 'six for General Training, seven for Academic');
SQL

# ---- the way back, and forward again: Academic imports of before keep their hash and their review
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); back_later; q -1 -f "$R" >/dev/null || fail "the way back"; S0=$(sig); [ "$S0" != "$S1" ] || fail "nothing went back"
[ "$(q -c "select string_agg(course, ' ' order by external_id) from library_imports l join library_tests t on t.id = l.test_id where external_id in ('reading-mock-01', 'reading-mock-02')")" = "ielts_academic ielts_general" ] || fail "a test lost its kind"
[ "$(q -c "select app.library_fingerprint(null, test_id, false) = saved_fingerprint from library_imports where external_id = 'reading-mock-01'")" = t ] || fail "an Academic import from before looks edited"
# a file imported before 0106 (it had no course), sent again now with one: already there
{ printf '\\set e `cat "%s"`\n' "$OUT/academic.json"; echo "select tests.login('d1'); select 'was ' || (import_library_batch(gen_random_uuid(), :'e'::jsonb #- '{0,course}', false)->'report'->0->>'action');"; } | q -f - | grep -qx "was unchanged" || fail "the hash of an Academic test changed"
q -1 -f "$M" >/dev/null || fail "forward again"; [ "$(sig)" = "$S1" ] || forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
back_later; q -1 -f "$R" >/dev/null; [ "$S0" = "$(sig)" ] || fail "the way back is not exact"; q -1 -f "$M" >/dev/null; forward_later
echo "PASS 0106 library general training"
