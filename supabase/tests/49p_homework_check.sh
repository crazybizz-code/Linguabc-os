#!/usr/bin/env bash
# 0107: homework is accepted, refused and stored exactly as before. The function of before runs next to the new one on every
# assignment section 10 left behind, on work of every question type, and on some hundred broken variants of it.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0107_homework_check.sql; R=rollback/0107_homework_check.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

# the function of before, taken from the way back, under another name
sed -n '/^CREATE OR REPLACE FUNCTION public.create_custom_assignment/,/\$function\$;$/p' "$R" | sed 's/public.create_custom_assignment/public.old_create_assignment/' > "$OUT/old.sql"
grep -q old_create_assignment "$OUT/old.sql" || fail "the old function was not found"
q -f "$OUT/old.sql"
psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0107 behaviour"
\set QUIET on
\o /dev/null
select tests.login(''); delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@hc.uz' from generate_series(41, 42) u;
insert into centers (name, slug) values ('Check', 'check-hc') returning id as c \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000041', 'academic_manager', 'active', 'Acad'), (:'c', '00000000-0000-0000-0000-000000000042', 'mentor', 'active', 'Mentor');
insert into storage.objects (bucket_id, name) values ('listening-audio', :'c' || '/00000000-0000-4000-8000-000000000001.mp3'), ('homework-files', :'c' || '/00000000-0000-4000-8000-000000000002.png');

-- one try: what was stored, or the message; nothing stays
create function tests.try_homework(p_fn text, c uuid, a jsonb) returns text language plpgsql as $$
declare v uuid; r text;
begin
  begin
    execute format('select public.%I($1,$2,$3::skill,$4::cefr_level,$5::assignment_source,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)', p_fn) into v
      using c, a->>'title', a->>'skill', a->>'level', a->>'source', a->>'passage', a->'questions', a->'answers', a->'groups', a->>'audio_url', a->>'audio_path', a->>'exam', a->>'course', a->'files', (a->>'mixed')::boolean, a->>'transcript';
    select (to_jsonb(x) - '{id,created_at,updated_at,approved_at}'::text[])::text || (to_jsonb(k) - 'assignment_id')::text into r from assignments x join assignment_keys k on k.assignment_id = x.id where x.id = v;
    raise exception using errcode = 'ZZ001', message = r;
  exception when sqlstate 'ZZ001' then return 'stored ' || sqlerrm; when others then return 'refused ' || sqlstate || ' ' || sqlerrm; end;
end $$;
create table tests.cases (name text, a jsonb);
-- 1. everything there is
insert into tests.cases select 'existing', jsonb_build_object('title', a.title, 'skill', a.skill, 'level', a.level, 'source', 'upload', 'passage', a.content->>'passage', 'questions', coalesce(a.content->'questions', '[]'), 'answers', coalesce(k.answers, '{}'),
   'groups', coalesce(a.content->'groups', '[]'), 'exam', a.content->>'exam', 'course', a.course, 'files', '[]'::jsonb, 'mixed', a.mixed) from assignments a left join assignment_keys k on k.assignment_id = a.id;
-- 2. good work of every kind
create table tests.good as select * from (values
  ('every type', '{"skill":"reading","questions":[{"id":"q1","type":"mc","prompt":" P ","options":["a","b"]},{"id":"q2","type":"multi","prompt":"P","options":["a","b","c","d"]},{"id":"q3","type":"tfng","prompt":"P"},{"id":"q4","type":"ynng","prompt":"P"},{"id":"q5","type":"gap","prompt":"P ___","max_words":2},{"id":"q6","type":"sentence","prompt":"P"},{"id":"q7","type":"matching","prompt":"P","group":"g1"},{"id":"q8","type":"headings","prompt":"P","group":"g2"},{"id":"q9","type":"open","prompt":"Write.","marks":5},{"id":"q10","type":"speak","prompt":"Say.","max_seconds":60}],
    "answers":{"q1":{"answer":0},"q2":{"answer":[0,2]},"q3":{"answer":"true"},"q4":{"answer":"not_given"},"q5":{"accepted":["cat"]},"q6":{"accepted":["He is."]},"q7":{"answer":1},"q8":{"answer":2}},"groups":[{"id":"g1","instructions":"I","options":["x","y"]},{"id":"g2","options":["i","ii","iii"]}],"passage":"  Text  "}'::jsonb),
  ('picture and figures', jsonb_build_object('skill', 'writing', 'course', 'ielts_academic', 'exam', 'writing', 'questions', jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'open', 'prompt', 'Chart', 'task', 'writing_academic_t1', 'data', '{"chart":"bar","columns":["a","b"],"rows":[["x","1"],["y","2"]]}'::jsonb, 'image', jsonb_build_object('path', :'c' || '/00000000-0000-4000-8000-000000000002.png', 'alt', 'A')), '{"id":"q2","type":"open","prompt":"Essay","task":"writing_t2"}'::jsonb), 'answers', '{}'::jsonb)),
  ('speaking test', '{"skill":"speaking","course":"ielts_general","exam":"speaking","questions":[{"id":"q1","type":"speak","prompt":"P1","task":"speaking_p1","max_seconds":45},{"id":"q2","type":"speak","prompt":"Card","task":"speaking_p2","max_seconds":120},{"id":"q3","type":"speak","prompt":"Again?","task":"speaking_p3","followup":true,"max_seconds":45}],"answers":{}}'),
  ('mixed with a recording', jsonb_build_object('skill', 'reading', 'course', 'general', 'mixed', true, 'passage', 'Read', 'transcript', ' Anna: hello ', 'audio_path', :'c' || '/00000000-0000-4000-8000-000000000001.mp3', 'questions', '[{"id":"q1","type":"mc","prompt":"P","options":["a","b"]},{"id":"q2","type":"open","prompt":"W","task":"writing_practice"}]'::jsonb, 'answers', '{"q1":{"answer":1}}'::jsonb)),
  ('listening', jsonb_build_object('skill', 'listening', 'passage', 'The script', 'audio_path', :'c' || '/00000000-0000-4000-8000-000000000001.mp3', 'questions', '[{"id":"q1","type":"gap","prompt":"P ___"}]'::jsonb, 'answers', '{"q1":{"accepted":["one"]}}'::jsonb))) x(name, a);
update tests.good set a = '{"title":"  Good work  ","level":"B1","source":"upload","groups":[],"files":[],"mixed":false}' || a;
insert into tests.cases select 'good: ' || name, a from tests.good;
-- 3. broken: every field of the work, of every question, answer and group taken away or replaced
insert into tests.cases
select 'field ' || f || ' = ' || left(coalesce(v::text, 'gone'), 40), case when v is null then a - f else a || jsonb_build_object(f, v) end
  from tests.good, (values ('title', '""'::jsonb), ('title', to_jsonb(repeat('x', 201))), ('passage', to_jsonb(repeat('x', 30001))), ('mixed', 'true'), ('mixed', 'false'), ('transcript', '"Script"'), ('transcript', to_jsonb(repeat('x', 30001))),
    ('audio_url', '"http://x.uz/a.mp3"'), ('audio_url', '"https://x.uz/a.mp3"'), ('audio_path', '"nothing.mp3"'), ('exam', '"speaking"'), ('exam', '"writing"'), ('exam', '"reading"'), ('course', '"general"'), ('course', '"ielts_academic"'), ('course', '"ielts_general"'), ('course', '"x"'),
    ('questions', '[]'), ('questions', '{}'), ('answers', '{}'), ('groups', null), ('groups', '[]'), ('files', '[{"path":"x"}]'), ('files', '{}'), ('source', '"library"'), ('skill', '"grammar"')) x(f, v);
insert into tests.cases
select format('question %s: %s = %s', i, f, coalesce(v::text, 'gone')), jsonb_set(g.a, array['questions', (i - 1)::text], case when v is null then q - f else q || jsonb_build_object(f, v) end)
  from tests.good g, jsonb_array_elements(g.a->'questions') with ordinality y(q, i), (values ('id', '"q1"'::jsonb), ('id', '""'), ('type', '"nothing"'), ('type', null), ('type', '"mc"'), ('type', '"gap"'), ('type', '"open"'), ('prompt', '" "'), ('options', '["one"]'), ('options', null), ('group', '"g9"'), ('group', null),
    ('max_words', '9'), ('marks', '0'), ('marks', '101'), ('max_seconds', '5'), ('max_seconds', '301'), ('task', '"writing_t2"'), ('task', '"speaking_p1"'), ('data', '{"chart":"x"}'), ('image', '{"path":"x"}'), ('followup', 'true')) x(f, v);
insert into tests.cases
select format('key %s = %s', k.key, coalesce(v::text, 'gone')), case when v is null then g.a #- array['answers', k.key] else jsonb_set(g.a, array['answers', k.key], v) end
  from tests.good g, jsonb_each(g.a->'answers') k, (values (null::jsonb), ('{}'), ('{"answer":99}'), ('{"answer":[0]}'), ('{"answer":"maybe"}'), ('{"accepted":[]}'), ('{"accepted":["one two three four five six"]}'), ('{"accepted":["..."]}')) x(v);
grant usage on schema tests to public; grant select on tests.cases to public;

create temp table outcome (who text, name text, was text, now text); grant all on outcome to public;
grant execute on function public.old_create_assignment to authenticated;
select tests.login('41'); set role authenticated;
insert into outcome select 'manager', name, tests.try_homework('old_create_assignment', :'c', a), tests.try_homework('create_custom_assignment', :'c', a) from tests.cases;
reset role; select tests.login('42'); set role authenticated;
insert into outcome select 'mentor', name, tests.try_homework('old_create_assignment', :'c', a), tests.try_homework('create_custom_assignment', :'c', a) from tests.cases where name like 'good%' or name like 'field%';
reset role; select tests.login('');
select tests.assert(not exists (select 1 from outcome where was is distinct from now), 'something is different: ' || coalesce((select name || ' was ' || left(was, 200) || ' now ' || left(now, 200) from outcome where was is distinct from now limit 1), ''));
select tests.assert((select count(*) filter (where was like 'stored%') >= 30 and count(*) filter (where was like 'refused P0001%') >= 200 and count(distinct was) filter (where was like 'refused P0001%') >= 30 from outcome), 'the comparison is too small');
\o
\pset format unaligned
\pset tuples_only on
select format('107a. %s tries: %s stored, %s refused with %s different messages; the same as before in every one', count(*), count(*) filter (where was like 'stored%'), count(*) filter (where was like 'refused%'), count(distinct was) filter (where was like 'refused%')) from outcome;
\o /dev/null
select tests.assert(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'), 'the parts are not for the outside') from pg_proc p where p.proname in ('check_homework', 'homework_content');
SQL

# ---- the way back, and forward again
q -c "drop function public.old_create_assignment" -c "drop table tests.cases, tests.good" >/dev/null
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); back_later; q -1 -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select to_regprocedure('app.homework_content(text,jsonb,jsonb,jsonb,text,text,text,text,jsonb,boolean)') is null and pg_get_functiondef(p.oid) ~ 'perform app.check_questions' from pg_proc p where proname = 'create_custom_assignment'")" = t ] || fail "not rolled back"
q -1 -f "$M" >/dev/null || fail "forward again"; forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
echo "PASS 0107 one check for homework"
