#!/usr/bin/env bash
# 0089: the public lead form and level test. Runs on its own copy of the
# database section 10 left behind ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0089 behaviour"
\set QUIET on
\o /dev/null
\set as_admin   'reset role; select tests.login(''a2''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student 'reset role; select tests.login(''a5''); set role authenticated;'
\set as_ownerB  'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_server  'reset role; select tests.login(''''); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
select id as ca from centers where slug = 'alpha' \gset
select count(*) as admins from memberships where center_id = :'ca' and status = 'active' and role in ('owner', 'admin') \gset

\echo '89a. off until an owner or admin turns it on'
:as_server
select tests.assert(lead_form_open('alpha') is null and lead_form_open('no-such-centre') is null, 'closed and unknown look the same');
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '901112233')$$, 'closed');
:as_mentor
select tests.expect_fail(format('select save_lead_form(%L, true, true)', :'ca'), 'forbidden');
:as_student
select tests.expect_fail(format('select save_lead_form(%L, true, true)', :'ca'), 'forbidden');
:as_ownerB
select tests.expect_fail(format('select save_lead_form(%L, true, true)', :'ca'), 'forbidden');
:as_admin
select save_lead_form(:'ca', true, true);
select tests.expect_count('select * from lead_forms where enabled', 1);
select tests.expect_fail(format('insert into lead_forms (center_id) values (%L)', :'ca'), 'permission denied');
:as_ownerB
select tests.expect_count('select * from lead_forms', 0);

\echo '89b. only the server may act for a visitor; no answers in the questions'
:as_anon
select tests.expect_fail($$select lead_form_open('alpha')$$, 'permission denied');
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '901112233')$$, 'permission denied');
select tests.expect_fail($$select lead_form_finish(gen_random_uuid(), '{}')$$, 'permission denied');
:as_admin
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '901112233')$$, 'permission denied');
:as_server
select tests.assert(jsonb_array_length(lead_form_open('alpha') -> 'questions') = 20, 'twenty questions');
select tests.assert(lead_form_open('alpha')::text !~ '"(answer|level)"', 'no key and no level in the questions');

\echo '89c. a visitor becomes a lead with a call due today, and staff are told'
select tests.expect_fail($$select lead_form_submit('alpha', 'A', '901112233')$$, 'name');
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '12345')$$, 'phone');
select tests.expect_fail(format($$select lead_form_submit('alpha', 'Visitor', '901112233', 'website', %L)$$, repeat('x', 501)), 'comment');
select lead_form_submit('alpha', '  Laylo   Visitor ', '90 111 89 01', 'instagram', 'Evenings please', 'h1') as e1 \gset
:as_super
select id as l1 from leads where phone_digits = '901118901' \gset
select tests.assert((select full_name = 'Laylo Visitor' and phone = '+998901118901' and source = 'instagram' and stage = 'new'
  and center_id = :'ca' and next_follow_up_on = app.center_today(:'ca') from leads where id = :'l1'), 'the lead');
select tests.assert((select count(*) from notifications where data ->> 'kind' = 'lead_form' and data ->> 'lead_id' = :'l1') = :admins, 'owners and admins are told once');
select tests.assert((select note from lead_events where lead_id = :'l1' and kind = 'form') = 'Evenings please', 'the comment is in the history');

\echo '89d. the same number again: no second lead, nothing overwritten'
update leads set full_name = 'Laylo (staff)', next_follow_up_on = null where id = :'l1';
:as_server
select lead_form_submit('alpha', 'Someone Else', '+998 (90) 111-89-01', 'nonsense', null, 'h1') as e2 \gset
:as_super
select tests.expect_count(format('select * from leads where phone_digits = %L', '901118901'), 1);
select tests.assert((select full_name = 'Laylo (staff)' and source = 'instagram' and next_follow_up_on = app.center_today(:'ca') from leads where id = :'l1'), 'kept, and due again');
update leads set stage = 'lost', lost_reason = 'price' where id = :'l1';
:as_server
select lead_form_submit('alpha', 'Laylo again', '901118901', 'nonsense', null, 'h1') as e3 \gset
:as_super
select tests.expect_count(format('select * from leads where phone_digits = %L', '901118901'), 2);
select tests.assert((select source from leads where phone_digits = '901118901' and stage = 'new') = 'website', 'a lost lead stays lost; an unknown source is the website');

\echo '89e. marking'
create temp table key as select id, level, answer from app.placement_questions;
grant select on key to service_role;
create function pg_temp.paper(p_ok text) returns jsonb language sql as $$   -- '43200': correct answers per level
  select jsonb_object_agg(id, case when n <= substr(p_ok, l::int, 1)::int then answer else (answer + 1) % 4 end)
    from (select *, row_number() over (partition by level order by id) n, dense_rank() over (order by level) l from key) k $$;
create temp table cases (ok text, level text);
insert into cases values ('00000','A0'), ('30000','A1'), ('44000','A2'), ('44400','B1'), ('44440','B2'), ('44444','C1'),
  ('24400','B1'), ('22000','A0'), ('43230','B2'), ('41444','A1'), ('04444','A0'), ('44432','B2');
insert into app.lead_form_entries (center_id, lead_id) select :'ca', :'l1' from cases;
do $$ declare c record; e uuid; r jsonb; begin
  for c in select * from cases loop
    select id into e from app.lead_form_entries where finished_at is null and ip_hash is null limit 1;
    r := public.lead_form_finish(e, pg_temp.paper(c.ok));
    perform tests.assert(r ->> 'level' = c.level, format('%s gives %s, got %s', c.ok, c.level, r));
  end loop; end $$;
:as_server
select tests.expect_fail(format('select lead_form_finish(%L, %L)', :'e3', '[1]'), 'answers');
select tests.assert(lead_form_finish(:'e3', '{"1": 1, "2": 0, "4": 2, "99": 1, "5": "x"}') = '{"correct": 3, "total": 20, "level": "A1"}', 'missing and odd answers are wrong answers');
select tests.expect_fail(format('select lead_form_finish(%L, %L)', :'e3', '{}'), 'finished');
select tests.expect_fail(format('select lead_form_finish(%L, %L)', gen_random_uuid(), '{}'), 'finished');
:as_super
select tests.assert((select test_correct = 3 and test_total = 20 and test_level = 'A1' and level = 'A1' from leads where phone_digits = '901118901' and stage = 'new'), 'on the lead');
update leads set level = 'IELTS 6.0' where id = :'l1';
update app.lead_form_entries set created_at = now() - interval '2 days' where id = :'e2';
:as_server
select tests.expect_fail(format('select lead_form_finish(%L, %L)', :'e2', '{}'), 'finished');
select lead_form_finish(:'e1', '{}');
:as_super
select tests.assert((select level = 'IELTS 6.0' and test_level = 'A0' from leads where id = :'l1'), 'the level staff wrote stays');

\echo '89f. limits, old address hashes, turning it off'
insert into app.lead_form_entries (center_id, lead_id, ip_hash) select :'ca', :'l1', 'busy' from generate_series(1, 30);
insert into app.lead_form_entries (center_id, lead_id, ip_hash, created_at) values (:'ca', :'l1', 'old', now() - interval '25 hours');
:as_server
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '901118902', 'website', null, 'busy')$$, 'busy');
select lead_form_submit('alpha', 'Visitor', '901118902', 'website', null, 'calm');
:as_super
select tests.expect_count($$select * from app.lead_form_entries where ip_hash = 'old'$$, 0);
insert into app.lead_form_entries (center_id, lead_id) select :'ca', :'l1' from generate_series(1, 300);
:as_server
select tests.expect_fail($$select lead_form_submit('alpha', 'Visitor', '901118903', 'website', null, 'calm')$$, 'busy');
:as_super
delete from app.lead_form_entries where ip_hash is null;
:as_admin
select save_lead_form(:'ca', true, false);
:as_server
select tests.assert(lead_form_open('alpha') -> 'questions' = '[]', 'no test, no questions');
:as_admin
select save_lead_form(:'ca', false, true);
:as_server
select tests.assert(lead_form_open('alpha') is null, 'off again');
:as_admin
select save_lead_form(:'ca', true, true);
SQL

# 89g. The same number sent six times at once: one lead.
for i in 1 2 3 4 5 6; do q "select lead_form_submit('alpha', 'Racer', '901118999', 'telegram', null, 'race')" > "$OUT/r$i" 2>&1 & done; wait
[ "$(q "select count(*) from leads where phone_digits = '901118999'")" = 1 ] || { cat "$OUT"/r*; fail "racing forms made several leads"; }
[ "$(sort -u "$OUT"/r* | grep -cE '^[0-9a-f-]{36}$')" -eq 6 ] || { cat "$OUT"/r*; fail "a racing form was refused"; }
echo "89g. six forms with one number at once: one lead"

# 89h. Rollback with rows in it, then on an empty database against the schema before, and re-apply.
M=0089_lead_form
[ -z "$(ls migrations | awk -F_ '$1 > "0089"')" ] && { psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run on used data"; }; }
R=${DB}_rb89
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 89 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0089 does not apply"; }
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the previous schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0089 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "89h. rollback restores the schema before 0089 exactly; re-apply works"
