#!/usr/bin/env bash
# 0094: the library import (dry run, all or nothing, twice the same, copies,
# corrections), review before publishing, who may do and read what, homework
# that keeps its text, the audit trail, and the rollback. Own copy of the
# database ($DB). The files are made up by library_entries.mjs (needs Node 22+).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0094_library_import.sql; R=rollback/0094_library_import.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
if ! command -v node >/dev/null; then echo "94. SKIPPED: needs Node 22+"; exit 0; fi
node --no-warnings tests/library_entries.mjs "$OUT"

F=$OUT psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0094 behaviour"
\set QUIET on
\o /dev/null
\set as_owner   'reset role; select tests.login(''a1''); set role authenticated;'
\set as_admin   'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad    'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student 'reset role; select tests.login(''a5''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_jamy    'reset role; select tests.login(''d1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_super   'reset role; select tests.login('''');'
:as_super
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
delete from active_roles;
select id as c from centers where slug = 'alpha' \gset
select id as cb from centers where slug = 'beta' \gset
select id as g from groups where name = 'AI group' \gset
\set four `cat "$F/four.json"`
\set turned `cat "$F/turned.json"`
\set a2 `cat "$F/a2.json"`
\set a_same_revision `cat "$F/a_same_revision.json"`
\set a_other_id `cat "$F/a_other_id.json"`
\set same_title `cat "$F/same_title.json"`
\set similar `cat "$F/similar.json"`
\set fresh `cat "$F/fresh.json"`
\set p2 `cat "$F/p2.json"`
\set l2 `cat "$F/l2.json"`
\set bad `cat "$F/bad.json"`
\set norm `cat "$F/norm.json"`
create function pg_temp.run(p_items jsonb, p_dry boolean default false, p_ok boolean default false) returns jsonb language sql as $$
  select public.import_library_batch(gen_random_uuid(), p_items, p_dry, '[]', p_ok) $$;
create function pg_temp.said(r jsonb) returns text language sql as $$ select (r->>'outcome') || ': ' || string_agg((x->>'action') || coalesce(' ' || (x->'errors'->>0), ''), ', ' order by o) from jsonb_array_elements(r->'report') with ordinality y(x, o) $$;
create temp table was as select (select count(*) from library_items) items, (select count(*) from library_tests) tests, (select count(*) from library_answer_keys) keys; grant select on was to public;

\echo '94a. only Jamy platform admins, and nobody else reads the import'
create temp table people (who text); insert into people values ('a1'), ('a2'), ('a3'), ('a4'), ('a5'), ('b1');
do $do$ declare w text; f text; begin
  for w in select who from people loop
    perform tests.login(w); set local role authenticated;
    foreach f in array array['import_library_batch(gen_random_uuid(), ''[{}]'')', 'library_review_state(''article-b1-01'')', 'review_library_import(''article-b1-01'', ''x'')', 'set_library_article_status(''x'', ''published'')', 'delete_library_article(''x'')'] loop
      perform tests.expect_fail('select ' || f, 'forbidden');
    end loop;
    reset role;
  end loop;
end $do$;
:as_anon
select tests.expect_fail('select import_library_batch(gen_random_uuid(), ''[{}]'')', 'permission denied');
:as_super
select tests.assert(not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'app'::regnamespace and p.proname in ('check_library_import', 'check_library_questions', 'check_library_ready', 'check_library_publish',
  'library_fingerprint', 'library_event', 'library_text', 'text_grams', 'library_title', 'test_questions', 'test_groups', 'keep_assignment_material', 'log_library_status') and has_function_privilege(r, p.oid, 'execute')), 'the inside functions are closed');

\echo '94b. a dry run saves nothing but its own result'
:as_jamy
select pg_temp.run(:'four', true) as r \gset
select tests.assert(pg_temp.said(:'r') = 'checked: create, create, create, create', pg_temp.said(:'r'));
select tests.assert((select count(*) from library_items) = (select items from was) and (select count(*) from library_tests) = (select tests from was) and not exists (select 1 from library_imports), 'nothing saved');
select tests.assert((select dry_run and outcome = 'checked' and total = 4 and created = 4 from library_import_batches), 'the check is on record');

\echo '94c. what the app let through by mistake stops here, with the whole batch'
select count(*) as n from jsonb_array_elements(:'bad'::jsonb) \gset
select tests.assert(:n = (select count(distinct x->>0) from jsonb_array_elements(:'bad'::jsonb) x) and :n = 30, 'cases');
create temp table cases as select x->>0 as name, x->1 as e, x->>2 as why from jsonb_array_elements(:'bad'::jsonb) x;
do $do$ declare v record; r jsonb; begin
  for v in select * from cases loop
    r := public.import_library_batch(gen_random_uuid(), jsonb_build_array(v.e), true);
    perform tests.assert(r->>'outcome' = 'refused' and r->'report'->0->'errors'->>0 ~ v.why, v.name || ' -> ' || coalesce(r->'report'->0->>'errors', 'accepted'));
  end loop;
end $do$;
select pg_temp.run(:'four'::jsonb || (select e from cases where name = 'no answer')) as r \gset
select tests.assert(:'r'::jsonb->>'outcome' = 'refused' and (select count(*) from library_items) = (select items from was), 'one bad entry: none is saved');
select import_library_batch(gen_random_uuid(), :'four', false, '[{"external_id":"x.json","errors":["This is not a JSON file."]}]') as r \gset
select tests.assert(:'r'::jsonb->>'outcome' = 'refused' and (:'r'::jsonb->'report'->4->'errors'->>0) = 'This is not a JSON file.' and not exists (select 1 from library_imports), 'one unreadable file: none is saved');
select tests.expect_fail('select import_library_batch(gen_random_uuid(), ''[]'')', '1 to 25');
select tests.expect_fail('select import_library_batch(gen_random_uuid(), (select jsonb_agg(''{}''::jsonb) from generate_series(1, 26)))', '1 to 25');
select tests.expect_fail('select import_library_batch(null, ''[{}]'')', 'malformed');

\echo '94d. imported: drafts, complete, keys apart; the same number and the same files change nothing'
\set b1 00000000-0000-4000-8000-000000000941
select import_library_batch(:'b1', :'four', false) as r \gset
select tests.assert(pg_temp.said(:'r') = 'imported: create, create, create, create', pg_temp.said(:'r'));
select import_library_batch(:'b1', :'four', false) as r2 \gset
select tests.assert(:'r'::jsonb = :'r2'::jsonb, 'the same batch again gives the same answer');
select tests.expect_fail(format('select import_library_batch(%L, ''[{}]'', true)', :'b1'), 'used before');
select tests.assert(pg_temp.said(pg_temp.run(:'four')) = 'imported: unchanged, unchanged, unchanged, unchanged', 'the same files again');
select tests.assert(pg_temp.said(pg_temp.run(:'turned')) = 'imported: unchanged', 'also with their fields in another order');
:as_super
select tests.assert((select count(*) = 2 and bool_and(status = 'draft' and source_name = 'Jamy' and created_by::text like '%d1') from library_items where id like 'jamy-%'), 'two draft items');
select tests.assert((select count(*) = 2 and bool_and(status = 'draft' and question_count = 40) from library_tests where title like 'QA %'), 'two draft tests');
select tests.assert((select i.questions = e->'questions' and k.answers = e->'answers' and i.body_html = e->>'body_html' and i.vocabulary = e->'vocabulary' and i.discussion = e->'discussion' and i.level_min = 'B1' and i.level_max = 'B1' and i.minutes = 3
  from library_items i join library_answer_keys k on k.item_id = i.id, (select :'four'::jsonb->0 as e) x where i.id = 'jamy-article-b1-01'), 'the article is what the file says');
select tests.assert((select t.sections = e->'sections' and k.answers = e->'answers' and k.transcripts = e->'transcripts' from library_imports l join library_tests t on t.id = l.test_id join library_test_keys k on k.test_id = t.id, (select :'four'::jsonb->3 as e) x where l.external_id = 'listening-mock-01'), 'the listening test too');
select tests.assert(not exists (select 1 from library_tests where sections::text ~ '"(answer|accepted|explanation|script|transcript)"') and not exists (select 1 from library_items where id like 'jamy-%' and questions::text ~ '"(answer|accepted|explanation)"'), 'no key and no script in what students can get');
select tests.assert(not exists (select 1 from library_import_batches where report::text ~* '(QA choice|15 minutes|QA note|"accepted"|QA because)'), 'none in the reports either');
select tests.assert((select count(*) from library_events where action = 'imported' and batch_id = :'b1' and actor::text like '%d1') = 4, 'four events, once');

\echo '94e. drafts, keys and scripts stay with Jamy'
create function pg_temp.sees() returns text language sql as $$ select (select count(*) from library_items where id like 'jamy-%') || ' ' || (select count(*) from library_answer_keys where item_id like 'jamy-%') || ' ' || (select count(*) from library_tests where title like 'QA %') || ' '
  || (select count(*) from library_test_keys) || ' ' || (select count(*) from library_imports) || ' ' || (select count(*) from library_import_batches) || ' ' || (select count(*) from library_events) $$;
do $do$ declare w text; begin
  for w in select who from people loop perform tests.login(w); set local role authenticated; perform tests.assert(pg_temp.sees() = '0 0 0 0 0 0 0', w || ' sees ' || pg_temp.sees()); reset role; end loop;
end $do$;
:as_jamy
select tests.assert((select count(*) from library_imports) = 4, 'Jamy reads the import');
select tests.expect_fail('insert into library_events (action, ref, title) values (''published'', ''x'', ''x'')', 'permission denied');
select tests.expect_fail('update library_imports set reviewed_at = now()', 'permission denied');
select tests.expect_fail('delete from library_events', 'permission denied');
update library_items set status = 'published' where id = 'jamy-article-b1-01';
select tests.assert((select status = 'draft' from library_items where id = 'jamy-article-b1-01'), 'nobody publishes around the functions');

\echo '94f. corrections and copies'
select tests.assert(pg_temp.said(pg_temp.run(:'a_same_revision')) ~ 'revision above 1', 'changed, same revision');
select tests.assert(pg_temp.said(pg_temp.run(:'a_other_id')) ~ 'imported as article-b1-01', 'the same content under another id');
select tests.assert(pg_temp.said(pg_temp.run(:'same_title')) ~ 'already has this title', 'the same title');
select tests.assert(pg_temp.said(pg_temp.run((:'fresh'::jsonb) || (:'fresh'::jsonb))) ~ 'same external id', 'twice in one batch');
select pg_temp.run(:'similar', true) as r \gset
select tests.assert(:'r'::jsonb->>'outcome' = 'checked' and (:'r'::jsonb->'report'->0->'similar'->0->>'percent')::int between 20 and 60 and :'r'::jsonb->'report'->0->'similar'->0->>'title' = 'QA article alfa B1', 'a text that repeats another one: ' || :'r');
select tests.assert(pg_temp.said(pg_temp.run(:'similar')) ~ 'refused: refused The text repeats', 'needs a yes');
select tests.assert(pg_temp.said(pg_temp.run(:'similar', false, true)) = 'imported: create', 'and goes in with one');
select tests.assert(pg_temp.said(pg_temp.run(:'a2', false, true)) = 'imported: update', 'a higher revision corrects a draft');
select tests.assert((select title = 'QA article corrected' from library_items where id = 'jamy-article-b1-01') and (select answers->'q1'->>'answer' = '1' from library_answer_keys where item_id = 'jamy-article-b1-01'), 'text and key together');
select tests.assert(pg_temp.said(pg_temp.run(jsonb_build_array(:'four'::jsonb->0))) ~ 'revision above 2', 'an old file does not come back');

\echo '94g. a new script drops its recording, and only that one'
:as_super
insert into storage.objects (bucket_id, name) values ('library-podcasts', 'podcasts/00000000-0000-4000-8000-0000000000aa.mp3');
update library_items set audio_path = 'podcasts/00000000-0000-4000-8000-0000000000aa.mp3', audio_url = 'https://x/library-podcasts/podcasts/00000000-0000-4000-8000-0000000000aa.mp3', duration_seconds = 60, minutes = 1 where id = 'jamy-podcast-a2-01';
update library_tests set sections = (select jsonb_agg(s || jsonb_build_object('audio_path', 'tests/x/' || (s->>'id') || '.mp3') order by o) from jsonb_array_elements(sections) with ordinality y(s, o)) where title = 'QA listening lima';
:as_jamy
select tests.assert(not (library_review_state('listening-mock-01')->>'edited')::boolean, 'a recording is not an edit');
select pg_temp.run(:'l2') as r \gset
select tests.assert(pg_temp.said(:'r') = 'imported: update' and :'r'::jsonb->'dropped_audio' = '[{"bucket":"library-audio","path":"tests/x/s2.mp3"}]', 'part 2 only: ' || (:'r'::jsonb->>'dropped_audio'));
select tests.assert((select string_agg(coalesce(s->>'audio_path', '-'), ' ' order by s->>'id') from library_tests t, jsonb_array_elements(sections) s where t.title = 'QA listening lima') = 'tests/x/s1.mp3 - tests/x/s3.mp3 tests/x/s4.mp3', 'the others stay');
select pg_temp.run(:'p2') as r \gset
select tests.assert(:'r'::jsonb->'dropped_audio'->0->>'path' like 'podcasts/%' and (select audio_url is null and audio_path is null and minutes is null and duration_seconds is null from library_items where id = 'jamy-podcast-a2-01'), 'the podcast needs a new one');

\echo '94h. review what is stored, then publish; a change needs another review'
select tests.expect_fail('select set_library_article_status(''jamy-article-b1-01'', ''published'')', 'Review this item');
select tests.expect_fail('select review_library_import(''article-b1-01'', ''x'')', 'changed while you were reading');
select tests.expect_fail(format('select review_library_import(''podcast-a2-01'', %L)', library_review_state('podcast-a2-01')->>'fingerprint'), 'Record the podcast');
select review_library_import('article-b1-01', library_review_state('article-b1-01')->>'fingerprint', '  read twice ');
select tests.assert((library_review_state('article-b1-01')->>'reviewed')::boolean and (select reviewed_by::text like '%d1' and review_note = 'read twice' from library_imports where external_id = 'article-b1-01'), 'reviewed by a named person');
:as_super
update library_items set body_html = body_html || '<p>slipped in</p>' where id = 'jamy-article-b1-01';
:as_jamy
select tests.expect_fail('select set_library_article_status(''jamy-article-b1-01'', ''published'')', 'changed after its review');
select tests.assert((library_review_state('article-b1-01')->>'edited')::boolean, 'and it shows as edited');
select jsonb_build_array(jsonb_set(:'a2'::jsonb->0, '{revision}', '3') || '{"title":"QA third"}') as a3 \gset
select tests.assert(pg_temp.said(pg_temp.run(:'a3')) ~ 'edited in Jamy', 'a file does not overwrite an edit');
select review_library_import('article-b1-01', library_review_state('article-b1-01')->>'fingerprint');
select set_library_article_status('jamy-article-b1-01', 'published');
select tests.assert(pg_temp.said(pg_temp.run(:'a3')) ~ 'published or hidden', 'nor something published');
select tests.assert(pg_temp.said(pg_temp.run(:'a2')) = 'imported: unchanged' and (select status = 'published' from library_items where id = 'jamy-article-b1-01'), 'the same file leaves it published');
select test_id as rt from library_imports where external_id = 'reading-mock-01' \gset
select test_id as lt from library_imports where external_id = 'listening-mock-01' \gset
select tests.expect_fail(format('select set_library_test_status(%L, ''published'')', :'rt'), 'Review this item');
select review_library_import('reading-mock-01', library_review_state('reading-mock-01')->>'fingerprint');
select set_library_test_status(:'rt', 'published');
select tests.expect_fail(format('select set_library_test_status(%L, ''published'')', :'lt'), 'each with its recording');
select set_library_test_status(:'rt', 'draft');
:as_super
update library_test_keys set answers = answers - 'q40' where test_id = :'rt';
:as_jamy
select tests.expect_fail(format('select set_library_test_status(%L, ''published'')', :'rt'), '40');

\echo '94i. podcasts written in Jamy: the key is checked when saving and when publishing'
\set pq '[{"id":"q1","type":"mc","prompt":"P?","options":["x y","z w"]},{"id":"q2","type":"tfng","prompt":"T."},{"id":"q3","type":"gap","prompt":"A ___","max_words":1}]'
\set pa '{"q1":{"answer":1},"q2":{"answer":"true"},"q3":{"accepted":["cat"]}}'
create function pg_temp.pod(p_id text, q jsonb, a jsonb) returns text language sql as $$ select save_library_podcast(p_id, 'QA own podcast', 'd', 'A1', 'A1', '{}', '[{"text":"Hello"}]', q, a, '[]', 'podcasts/00000000-0000-4000-8000-0000000000aa.mp3', 'https://x/library-podcasts/podcasts/00000000-0000-4000-8000-0000000000aa.mp3', 60) $$;
select pg_temp.pod(null, '[]', '{}') as pod \gset
select pg_temp.pod(:'pod', :'pq', :'pa');
create temp table badkey as select unnest(array['{"q1":{"answer":7},"q2":{"answer":"true"},"q3":{"accepted":["cat"]}}', '{"q1":{"answer":1},"q2":{"answer":"true"}}', '{"q1":{"answer":1},"q2":{"answer":"true"},"q3":{"accepted":[]}}',
  '{"q1":{"answer":1},"q2":{"answer":"true"},"q3":{"accepted":["cat"]},"q4":{"answer":1}}']) as k;
select tests.expect_fail(format('select pg_temp.pod(%L, %L, %L)', :'pod', :'pq', k), 'q|answer') from badkey;
:as_super
update library_answer_keys set answers = answers - 'q2' where item_id = :'pod';
:as_jamy
select tests.expect_fail(format('select set_library_podcast_status(%L, ''published'')', :'pod'), '2');
select pg_temp.pod(:'pod', :'pq', :'pa');
select set_library_podcast_status(:'pod', 'published');   -- not imported, so no review is asked for

\echo '94j. homework keeps its text, recording and key when the item goes'
:as_mentor
select assign_library_item(:'c', 'jamy-article-b1-01', :'g', now() + interval '1 day') as ha \gset
select assign_library_item(:'c', :'pod', :'g', now() + interval '1 day') as hp \gset
:as_jamy
select set_library_article_status('jamy-article-b1-01', 'hidden');
select set_library_podcast_status(:'pod', 'draft');
select save_library_podcast(:'pod', 'QA own podcast', 'd', 'A1', 'A1', '{}', '[{"text":"Another text"}]', :'pq', '{"q1":{"answer":0},"q2":{"answer":"true"},"q3":{"accepted":["dog"]}}', '[]', null, null, 0);
delete from storage.objects where bucket_id = 'library-podcasts';
:as_super
select tests.assert((select count(*) from storage.objects where bucket_id = 'library-podcasts' and name like '%aa.mp3') = 1, 'the recording homework plays cannot be deleted');
:as_student
select tests.assert(not exists (select 1 from library_items where id in ('jamy-article-b1-01', :'pod')), 'gone from the library');
select tests.assert((select m.body_html like '%slipped in%' and jsonb_array_length(m.vocabulary) = 5 from homework h join assignment_materials m on m.assignment_id = h.assignment_id where h.id = :'ha'), 'the article is still there for homework');
select tests.assert((select m.transcript = '[{"text":"Hello"}]' and m.audio_url like 'https://x/%' from homework h join assignment_materials m on m.assignment_id = h.assignment_id where h.id = :'hp'), 'the podcast as it was');
select tests.assert(not exists (select 1 from assignment_keys) and not exists (select 1 from library_answer_keys where item_id like 'jamy-%'), 'no keys for students');
select save_submission(:'hp', '{"q1":1,"q2":"true","q3":"cat"}', true);
select tests.assert((my_homework_result(:'hp')->>'score')::numeric = 100, 'marked with the key it was set with');
select tests.expect_fail('update assignment_materials set title = ''x''', 'permission denied');
:as_mentor
select tests.assert((select count(*) from assignment_materials where library_item_id = 'jamy-article-b1-01') = 1, 'the mentor opens it too');
select tests.expect_fail(format('select assign_library_item(%L, ''jamy-article-b1-01'', %L, now() + interval ''1 day'')', :'c', :'g'), 'not found');
:as_other
select tests.assert(not exists (select 1 from assignment_materials where center_id = :'c' or library_item_id = 'jamy-article-b1-01'), 'another centre does not');
:as_anon
select tests.expect_fail('select * from assignment_materials', 'permission denied');
:as_jamy
select tests.expect_fail('select delete_library_article(''jamy-article-b1-01'')', 'used by students');

\echo '94k. every change of status is on record, whoever made it'
select tests.assert((select string_agg(action, ' ' order by id) from library_events where ref = 'jamy-article-b1-01') = 'imported updated reviewed reviewed published hidden', (select string_agg(action, ' ' order by id) from library_events where ref = 'jamy-article-b1-01'));
select tests.assert((select string_agg(action, ' ' order by id) from library_events where ref = :'pod') = 'published draft', 'podcasts from the editor too');
select delete_library_article('jamy-article-b1-04');
select tests.assert((select external_id = 'article-b1-04' and actor::text like '%d1' from library_events where action = 'deleted' and ref = 'jamy-article-b1-04'), 'and a deletion, with where it came from');
select tests.assert(not exists (select 1 from library_imports where external_id = 'article-b1-04') and pg_temp.said(pg_temp.run(:'similar', false, true)) = 'imported: create', 'a deleted draft can be imported again');

\echo '94l. marking reads answers as the checks do'
:as_super
select tests.assert(bool_and(app.norm_answer(x->>0) = x->>1), string_agg(x->>0 || ' -> ' || app.norm_answer(x->>0) || ' / ' || (x->>1), '; ') filter (where app.norm_answer(x->>0) <> x->>1)) from jsonb_array_elements(:'norm'::jsonb) x;
SQL

echo '94m. three imports of one file at once: one after the other, one item'
psql -q -d "$DB" -c "create function tests.imp(p jsonb) returns text language plpgsql as \$\$ begin perform tests.login('d1'); return import_library_batch(gen_random_uuid(), p, false)->'report'->0->>'action'; end \$\$"
for i in 1 2 3; do { printf '\\set e `cat "%s"`\n' "$OUT/fresh.json"; echo "select tests.imp(:'e');"; } | psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -f - > "$OUT/r$i" 2>&1 & done; wait
[ "$(sort "$OUT"/r1 "$OUT"/r2 "$OUT"/r3 | tr '\n' ' ')" = "create unchanged unchanged " ] || { cat "$OUT"/r?; fail "imports at once"; }

echo '94n. the way back: refused while homework needs it, then exactly the schema before; old homework gets its copy'
psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f rollback/0109_library_sets.down.sql >/dev/null   # the later one goes back first: its tables use this one's history
if psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f $R >"$OUT/log" 2>&1; then fail "rolled back although homework would lose its text"; fi
grep -q "Publish them again first" "$OUT/log" || { cat "$OUT/log"; fail "refused for another reason"; }
psql -q -d "$DB" -c "update library_items set status = 'published' where id in (select library_item_id from assignment_materials)"
psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f $R >/dev/null
[ "$(psql -qtA -d "$DB" -c "select count(*) from library_items where id like 'jamy-%'")" -ge 3 ] || fail "the imported items stay"
psql -q -d "$DB" -c "update library_items set status = 'hidden' where id = 'jamy-article-b1-01'"
psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f $M
[ "$(psql -qtA -d "$DB" -c "select (select count(*) from assignments a join library_items i on i.id = a.library_item_id) - (select count(*) from assignment_materials), (select count(*) from assignment_materials where library_item_id = 'jamy-article-b1-01')")" = "0|1" ] || fail "old homework has no copy"
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ ! "$f" < "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$M"; psql -q -d postgres -c "drop database $B" >/dev/null
echo "94a-94n. library import, review, homework's own copy, access, the way back"
