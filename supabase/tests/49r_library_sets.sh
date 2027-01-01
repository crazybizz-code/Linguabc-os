#!/usr/bin/env bash
# 0109: Library sets. Every material at every level comes in, is reviewed, set as homework, answered, marked and shown by the rules of
# ordinary homework; nobody but staff sees what is theirs. The files are made up by library_set_entries.mjs (needs Node 22+).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0109_library_sets.sql; R=rollback/0109_library_sets.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }
command -v node >/dev/null || { echo "109. SKIPPED: needs Node 22+"; exit 0; }
node --no-warnings tests/library_set_entries.mjs "$OUT"

F=$OUT psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0109 behaviour"
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''61''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''62''); set role authenticated;'
\set as_other  'reset role; select tests.login(''63''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''64''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''66''); set role authenticated;'
\set as_acad   'reset role; select tests.login(''67''); set role authenticated;'
\set as_far    'reset role; select tests.login(''68''); set role authenticated;'
\set as_jamy   'reset role; select tests.login(''69''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@ls.uz' from generate_series(61, 69) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000069');
insert into centers (name, slug, assessment_enabled) values ('Sets', 'sets-ls', false) returning id as c \gset
insert into centers (name, slug) values ('Far', 'far-ls') returning id as c2 \gset
create temp table m as with x as (insert into memberships (center_id, user_id, role, status, full_name)
  select case when u = 68 then :'c2' else :'c' end::uuid, ('00000000-0000-0000-0000-0000000000' || u)::uuid, r::member_role, 'active', r || u from (values (61, 'owner'), (62, 'mentor'), (63, 'mentor'), (64, 'student'), (66, 'parent'), (67, 'academic_manager'), (68, 'academic_manager')) v(u, r) returning id, full_name) select * from x;
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'E', 'E') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) select :'c', :'b', :'co', id, 'G1', 10 from m where full_name = 'mentor62' returning id as g \gset
insert into students (center_id, full_name, membership_id, status) select :'c', 'Ali', id, 'active' from m where full_name = 'student64' returning id as ali \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'ali', :'g', 100000, 'active', current_date - 60);
\set one `cat "$F/one.json"`
\set two `cat "$F/two.json"`
\set keys `cat "$F/keys.json"`
\set examples `cat "$F/examples.json"`
\set same_content `cat "$F/same_content.json"`
\set same_title `cat "$F/same_title.json"`
\set same_title_other_level `cat "$F/same_title_other_level.json"`
\set similar_text `cat "$F/similar_text.json"`
\set same_questions `cat "$F/same_questions.json"`
\set rubric `cat "$F/rubric.json"`
\set g2 `cat "$F/g2.json"`
\set draft2 `cat "$F/draft2.json"`
\set bad `cat "$F/bad.json"`
create function tests.run109(p_items jsonb, p_dry boolean default false, p_ok boolean default false) returns jsonb language sql as $$ select public.import_library_batch(gen_random_uuid(), p_items, p_dry, '[]', p_ok) $$;
create function tests.said109(r jsonb) returns text language sql as $$ select (r->>'outcome') || ': ' || string_agg((x->>'action') || coalesce(' ' || (x->'errors'->>0), ''), ', ' order by o) from jsonb_array_elements(r->'report') with ordinality y(x, o) $$;
create function tests.set_id(p text) returns uuid language sql as $$ select md5('jamy-library/' || p)::uuid $$;
create table tests.keys109 as select key as external_id, value as answers from jsonb_each(:'keys'::jsonb); grant select on tests.keys109 to public;
create function tests.right109(p text) returns jsonb language sql as $$ select coalesce(jsonb_object_agg(e.key, coalesce(e.value->'answer', e.value->'accepted'->0)), '{}') from tests.keys109 k, jsonb_each(k.answers) e where k.external_id = p $$;
create temp table was as select (select count(*) from library_items) i, (select count(*) from library_tests) t, (select count(*) from ai_requests) ai; grant select on was to public;

\echo '109a. only Jamy; the database refuses what the app would refuse, one wrong set refuses the batch'
do $do$ declare w text; f text; begin
  foreach w in array array['61', '62', '64', '66', '67', '68'] loop
    perform tests.login(w); set local role authenticated;
    foreach f in array array['tests.run109(''[{}]'')', 'set_library_set_status(gen_random_uuid(), ''published'')', 'delete_library_set(gen_random_uuid())'] loop perform tests.expect_fail('select ' || f, 'forbidden'); end loop;
    perform tests.expect_fail('select app.check_library_set(''{}'')', 'permission denied');
    perform tests.expect_fail('insert into library_sets (id) values (gen_random_uuid())', 'permission denied');
    reset role;
  end loop;
end $do$;
:as_jamy
select tests.assert(r->>'outcome' = 'refused' and r->'report'->0->'errors'->>0 ~ (x->>2), (x->>0) || ': ' || (r->'report'->0)::text) from (select x, tests.run109(jsonb_build_array(x->1)) r from jsonb_array_elements(:'bad'::jsonb) x) y;
select tests.assert(tests.said109(tests.run109(jsonb_build_array(:'one'::jsonb->0, :'bad'::jsonb->0->1))) like 'refused: create, refused%', 'all or nothing');
select tests.expect_count('select * from library_sets', 0);

\echo '109b. every material at every level: checked, imported as drafts, the same files again change nothing'
select tests.assert(tests.run109(:'one', true)->>'outcome' = 'checked', 'dry run'); select tests.expect_count('select * from library_sets', 0);
select tests.assert(r->>'outcome' = 'imported' and (select bool_and(x->>'action' = 'create' and not x ? 'similar') from jsonb_array_elements(r->'report') x), coalesce((select string_agg(x::text, ' ') from jsonb_array_elements(r->'report') x where x->>'action' <> 'create' or x ? 'similar'), r::text)) from (select tests.run109(:'one') r) x;
select tests.assert(r->>'outcome' = 'imported' and (select bool_and(x->>'action' = 'create' and not x ? 'similar') from jsonb_array_elements(r->'report') x), coalesce((select string_agg(x::text, ' ') from jsonb_array_elements(r->'report') x where x->>'action' <> 'create' or x ? 'similar'), r::text)) from (select tests.run109(:'two') r) x;
select tests.assert(tests.said109(tests.run109(:'one')) !~ 'create|update|refused:', 'twice');
select tests.assert((select count(*) = 46 and count(distinct (kind, level)) = 42 and bool_and(status = 'draft') from library_sets), 'seven kinds, six levels');
select tests.assert((select count(*) = 46 and bool_and(k.answers = :'keys'::jsonb->i.external_id) from library_imports i join library_set_keys k on k.set_id = i.set_id), 'the keys');
select tests.assert((select bool_and(content::text !~ '"answer"|accepted|explanation|QA-MODEL|teacher note|Anna:') from library_sets), 'nothing for staff only in what a student will get');
select tests.assert((select i = (select count(*) from library_items) and t = (select count(*) from library_tests) from was), 'nothing else came');
select tests.assert((select skill::text || ',' || course || ',' || (content->>'exam') || ',' || question_count from library_sets where id = tests.set_id('speaking-b2-002')) = 'speaking,ielts_academic,speaking,8', 'a whole Speaking test');
select tests.assert(tests.run109(:'examples', true)->>'outcome' = 'checked', 'the authors'' examples: ' || tests.said109(tests.run109(:'examples', true)));

\echo '109c. copies'
select tests.assert(tests.said109(tests.run109(:'same_content')) ~ 'same content was imported as grammar-b1-001', 'content');
select tests.assert(tests.said109(tests.run109(:'same_title')) ~ 'already has this title', 'title');
select tests.assert(tests.said109(tests.run109(:'same_title_other_level', true)) = 'checked: create', 'the same topic at another level is another set');
select tests.assert(r->'report'->0->'similar'->0->>'percent' ~ '^(3|4)\d$', 'a repeated text: ' || r::text) from (select tests.run109(:'similar_text', true) r) x;
select tests.assert(tests.said109(tests.run109(:'similar_text')) ~ 'repeats another one' and tests.said109(tests.run109(:'same_questions')) ~ 'repeats another one', 'not without a second look');
select tests.assert(jsonb_array_length(r->'report'->0->'similar') = 1 and r->'report'->0->'similar'->0->>'title' = 'QA grammar grb1n01' and (r->'report'->0->'similar'->0->>'percent')::int >= 50, 'three questions again: ' || r::text) from (select tests.run109(:'same_questions', true) r) x;
select tests.assert(not (r->'report'->0 ? 'similar') and not (r->'report'->1 ? 'similar'), 'the sentences of every IELTS task are not copies: ' || r::text) from (select tests.run109(:'rubric', true) r) x;

\echo '109d. a correction of a draft, then review and publishing; listening waits for its recording'
select tests.assert(tests.said109(tests.run109(:'draft2')) = 'imported: update', 'a second revision');
select tests.assert(title = 'QA vocabulary voa1n01 corrected', 'corrected') from library_sets where id = tests.set_id('vocabulary-a1-001');
select tests.expect_fail(format('select set_library_set_status(%L, ''published'')', tests.set_id('grammar-b1-001')), 'Review this item');
select tests.assert(library_review_state('section-b1-001')->>'problem' = 'Add the recording before publishing.', 'says what is missing');
select tests.expect_fail($$select review_library_import('section-b1-001', library_review_state('section-b1-001')->>'fingerprint')$$, 'Add the recording');
select tests.expect_fail($$select review_library_import('grammar-b1-001', 'x')$$, 'changed while');
select tests.assert(library_review_state('grammar-b1-001') - 'fingerprint' = '{"edited":false,"problem":null,"reviewed":false}', 'ready');
select review_library_import(external_id, library_review_state(external_id)->>'fingerprint', 'QA read') from library_imports where set_id is not null and material <> 'listening_section';
select set_library_set_status(set_id, 'published') from library_imports where set_id is not null and material <> 'listening_section';
select tests.assert((select count(*) = 40 from library_sets where status = 'published' and published_at is not null), '40 published');
select tests.assert((select string_agg(action, ',' order by id) from library_events where external_id = 'grammar-b1-001') = 'imported,reviewed,published', 'the history');
select tests.assert(tests.said109(tests.run109(:'g2')) ~ 'published or hidden', 'published content is not overwritten');

\echo '109e. who sees what'
:as_mentor select tests.expect_count('select * from library_sets', 40); select tests.expect_count('select * from library_set_keys', 0); select tests.expect_count('select * from library_imports', 0);
           select tests.assert(library_set_key(:'c', tests.set_id('grammar-b1-001')) is null, 'no key while the Library is limited');
           select tests.expect_fail(format('select library_review_state(%L)', 'grammar-b1-001'), 'forbidden');
:as_ali    select tests.expect_count('select * from library_sets', 0); select tests.expect_count('select * from library_set_keys', 0); select tests.assert(library_set_key(:'c', tests.set_id('grammar-b1-001')) is null, 'student');
           select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('grammar-b1-001'), :'g'), 'forbidden');
           select tests.expect_fail(format('select practice_library_item(%L, ''{}'')', tests.set_id('grammar-b1-001')), '.');
:as_parent select tests.expect_count('select * from library_sets', 0);
:as_other  select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('grammar-b1-001'), :'g'), 'forbidden');
:as_owner  select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('grammar-b1-001'), :'g'), 'forbidden');
:as_far    select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('grammar-b1-001'), :'g'), 'forbidden');
           select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c2', tests.set_id('grammar-b1-001'), :'g'), 'forbidden');

\echo '109f. ten different ones, then the Library has to be open'
:as_mentor
create temp table hw as select external_id, null::uuid h from (select 'x' external_id) x where false; grant all on hw to public;
select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('section-b1-001'), :'g'), 'not in the Library');
select assign_library_set(:'c', tests.set_id('grammar-' || l || '-001'), :'g', now() + interval '1 day') from unnest('{a1,a2,b1,b2,c1,c2}'::text[]) l;
select assign_library_set(:'c', tests.set_id('vocabulary-' || l || '-001'), :'g', now() + interval '1 day') from unnest('{a1,a2,b1,b2}'::text[]) l;
select assign_library_set(:'c', tests.set_id('grammar-a1-001'), :'g', now() + interval '1 day');
select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('mixed-b1-001'), :'g'), '10 different Library items');
select tests.assert((select count(*) = 10 from assignments where center_id = :'c'), 'set twice: one copy');
:as_super insert into center_library_access (center_id) values (:'c');
:as_mentor select tests.assert(library_set_key(:'c', tests.set_id('mixed-b1-001'))->'staff_notes'->'models'->>'q7' = 'QA-MODEL mib1n01', 'open: the key and the notes before setting it');
:as_far    select tests.assert(library_set_key(:'c', tests.set_id('mixed-b1-001')) is null and library_set_key(:'c2', tests.set_id('mixed-b1-001')) is null, 'only for that centre');

\echo '109g. all forty set, answered and marked without AI'
:as_mentor insert into hw select 'x', null where false;
insert into hw select l.x, assign_library_set(:'c', tests.set_id(l.x), :'g', now() + interval '1 day', 'QA note') from (select unnest(array(select k from jsonb_object_keys(:'keys'::jsonb) k where k !~ '^section')) x) l;
select tests.assert((select count(*) = 40 from hw) and (select count(*) = 40 and bool_and(source = 'library' and status = 'approved') from assignments where center_id = :'c'), 'forty');
select tests.assert((select bool_and(a.title = s.title and a.level = s.level and a.course = s.course and a.skill = s.skill and a.mixed = s.mixed and a.content = s.content) from assignments a join library_sets s on s.id = a.library_set_id where a.center_id = :'c'), 'the same work');
:as_ali
select tests.assert((select bool_and(content::text !~ '"answer"|accepted|QA-MODEL|teacher note') from assignments where library_set_id is not null), 'no key for the student');
select start_exam(h.id) from homework h join hw on hw.h = h.id where h.exam is not null;
do $do$ declare r record; v_a jsonb; begin
  for r in select hw.h, hw.external_id, x.exam, a.content->'questions' q from hw join homework x on x.id = hw.h join assignments a on a.id = x.assignment_id loop
    v_a := (select coalesce(jsonb_object_agg(q->>'id', 'QA my own words'), '{}') from jsonb_array_elements(r.q) q where q->>'type' = 'open');
    if r.exam is null then perform save_submission(r.h, v_a || tests.right109(r.external_id), true); else perform save_exam(r.h, v_a, true); end if;
  end loop;
end $do$;
select tests.assert((select count(*) = 40 and bool_and(status = 'submitted') from submissions where homework_id in (select h from hw)), 'forty handed in');
select tests.assert((select bool_and(r->'key' = 'null' and r->'marks' = 'null' and not r ? 'models' and r::text !~ 'QA-MODEL|teacher note|because') from (select my_homework_result(h) r from hw) x), 'no answers yet');
select tests.assert((select count(*) = 24 and bool_and((my_homework_result(h)->>'answers_hidden')::boolean) from hw where external_id ~ '^(grammar|vocabulary|passage|mixed)'), 'and it says so');
:as_super
select tests.assert((select bool_and((v->>'earned')::int = (v->>'total')::int) and count(*) = 6*6 + 6*6 + 6*4 + 6*6 from hw join homework x on x.id = hw.h join assignments a on a.id = x.assignment_id join assignment_keys k on k.assignment_id = a.id
   join submissions s on s.homework_id = hw.h, jsonb_each(app.mark_map(a.content->'questions', k.answers, s.answers)) e(id, v)), 'every right answer is marked right');
select tests.assert((select bool_and(score = 100) from submissions s join hw on hw.h = s.homework_id where external_id ~ '^(grammar|vocabulary|passage)'), 'marked at once');
select tests.assert((select bool_and(score is null) from submissions s join hw on hw.h = s.homework_id where external_id ~ '^(mixed|writing|speaking)'), 'writing and speaking wait for the teacher');
create temp table subs as select s.id, hw.* from submissions s join hw on hw.h = s.homework_id; grant select on subs to public;
:as_mentor
select review_submission(id, 72, 'QA good work') from subs where external_id ~ '^(mixed|writing|speaking)';
select tests.assert((select staff_notes->>'teacher' ~ 'QA teacher note' from assignment_keys k join homework x on x.assignment_id = k.assignment_id join hw on hw.h = x.id where external_id = 'mixed-b1-001'), 'the mentor reads the notes');
select tests.assert((select r->>'closed' = 'true' and (r->>'models')::boolean and r->>'elsewhere' = '0' from (select homework_answer_state(h) r from hw where external_id = 'mixed-b1-001') x), 'there is a model answer to show');
select release_homework_answers(h, 'answers') from hw where external_id = 'mixed-b1-001';
:as_ali
select tests.assert((select r->>'score' = '72.00' and r->'key'->'q2' ? 'accepted' and not r ? 'models' and r::text !~ 'teacher note' from (select my_homework_result(h) r from hw where external_id = 'mixed-b1-001') x), 'answers, not the model answer: ' || (select left(my_homework_result(h)::text, 500) from hw where external_id = 'mixed-b1-001'));
:as_mentor select release_homework_answers(h, 'models') from hw where external_id = 'mixed-b1-001';
:as_ali    select tests.assert((select r->'models'->>'q7' = 'QA-MODEL mib1n01' and r::text !~ 'teacher note' from (select my_homework_result(h) r from hw where external_id = 'mixed-b1-001') x), 'and now it');
:as_super  select tests.assert((select ai = (select count(*) from ai_requests) from was) and not exists (select 1 from assessment_jobs where submission_id in (select id from subs)), 'no AI anywhere');

\echo '109h. corrected in the Library: homework keeps its copy, the next one gets the new version'
:as_jamy select set_library_set_status(tests.set_id('grammar-b1-001'), 'draft'); select tests.assert(tests.said109(tests.run109(:'g2')) = 'imported: update', 'the correction');
         select review_library_import('grammar-b1-001', library_review_state('grammar-b1-001')->>'fingerprint'); select set_library_set_status(tests.set_id('grammar-b1-001'), 'published');
:as_mentor select assign_library_set(:'c', tests.set_id('grammar-b1-001'), :'g', now() + interval '1 day') as h2 \gset
           select tests.assert((select count(*) = 2 from assignments where library_set_id = tests.set_id('grammar-b1-001')), 'two versions');
           select tests.assert((select k.answers->'q1'->>'explanation' = 'QA corrected' from homework x join assignment_keys k on k.assignment_id = x.assignment_id where x.id = :'h2'), 'the new key');
           select tests.assert((select (homework_answer_state(h)->>'elsewhere')::int = 2 from hw where external_id = 'grammar-b1-001'), 'and a warning that another version is still open');
:as_super  select tests.assert((select k.answers = (:'keys'::jsonb)->'grammar-b1-001' from hw join homework x on x.id = hw.h join assignment_keys k on k.assignment_id = x.assignment_id where external_id = 'grammar-b1-001'), 'the old key stays with the old homework');
           select status as st from submissions where homework_id = (select h from hw where external_id = 'grammar-b1-001') \gset
:as_jamy   select set_library_set_status(tests.set_id('grammar-b2-001'), 'hidden');
           select tests.expect_fail(format('select delete_library_set(%L)', tests.set_id('grammar-b2-001')), 'set as homework');
           select tests.expect_fail(format('select delete_library_set(%L)', tests.set_id('no-such-set')), 'Only drafts');
           select delete_library_set(tests.set_id('section-a1-001')); select tests.assert(not exists (select 1 from library_imports where external_id = 'section-a1-001') and (select action = 'deleted' from library_events order by id desc limit 1), 'a draft is gone, the history knows');
:as_mentor select tests.expect_fail(format('select assign_library_set(%L, %L, %L, now() + interval ''1 day'')', :'c', tests.set_id('grammar-b2-001'), :'g'), 'not in the Library');
:as_ali    select tests.assert((select my_homework_result(h) is not null from hw where external_id = 'grammar-b2-001') and (select count(*) = 1 from assignments where library_set_id = tests.set_id('grammar-b2-001')), 'hidden: the homework stays');
SQL

# ---- articles, podcasts and tests come in as before (49c does it all on this version); the way back, and forward again
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); A=$(q -c "select md5(string_agg(a.id::text || a.content::text || k.answers::text, '' order by a.id)) from assignments a join assignment_keys k on k.assignment_id = a.id"); back_later
q -1 -f "$R" >"$OUT/log" 2>&1 && fail "went back over the sets"; grep -q "Export library_sets" "$OUT/log" || fail "another reason: $(cat "$OUT/log")"
q -1 -c "set jamy.sets_exported = 'yes'" -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select to_regclass('library_sets') is null and not exists (select 1 from library_imports where material like '%_set')")" = t ] || fail "not rolled back"
[ "$A" = "$(q -c "select md5(string_agg(a.id::text || a.content::text || k.answers::text, '' order by a.id)) from assignments a join assignment_keys k on k.assignment_id = a.id")" ] || fail "homework did not survive the way back"
q -1 -f "$M" >/dev/null || fail "forward again"; forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
echo "PASS 0109 library sets"
