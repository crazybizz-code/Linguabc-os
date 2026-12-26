#!/usr/bin/env bash
# 0090: the overall AI limit (races, New Year, deletion, the library outside
# it, marking on hold), the same request twice (races, replay, stale), unknown
# costs read later, speaking reservations, and the rollback. Runs on its own
# copy of the database section 10 left behind ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through supabase/tests/run.sh}
M=0090_ai_total_and_once
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
# Supabase's postgres is no superuser and may not attach a setting of ours to a function
! grep -nE "^(alter|create).*\) (re)?set app\." migrations/$M.sql rollback/$M.down.sql || { echo 'FAIL: needs a superuser'; exit 1; }
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0090 behaviour"
\set QUIET on
\o /dev/null
\set as_mentor  'reset role; select tests.login(''a4''); set role authenticated;'
\set as_owner   'reset role; select tests.login(''a1''); set role authenticated;'
\set as_student 'reset role; select tests.login(''a5''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_jamy    'reset role; select tests.login(''d1''); set role authenticated;'
\set as_server  'reset role; select tests.login(''''); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
delete from active_roles;
select id as ca from centers where slug = 'alpha' \gset
insert into center_ai_limits (center_id, plan_code) values (:'ca', 'pilot') on conflict (center_id) do nothing;
update center_ai_limits set plan_code = 'pilot', features = '{assessment,generate,extract,audio}', monthly_budget_usd = null, no_budget_cap = true, valid_until = null where center_id = :'ca';
delete from app.ai_once; delete from ai_requests; delete from app.ai_other_spend;
create temp table fp as select repeat('a', 64) as a, repeat('b', 64) as b; grant select on fp to public;
update app.ai_total set library_on = default;   -- section 10 had switched it on
select tests.assert((select cap_usd = 30 and period = 'total' and not library_on from app.ai_total), 'starts at $30 in all, library off');

\echo '90a. the overall limit counts everything, but the Jamy library, and does not start again in January'
insert into ai_requests (center_id, kind, created_at, reserved_usd, cost_usd, cost_status, ok, finished_at) values
  (:'ca', 'generate', '2026-12-05', 0.05, 10, 'provider', true, '2026-12-05'),         -- known
  (:'ca', 'audio', '2026-12-31 23:00+05', 4, null, 'unknown', false, '2026-12-31'),    -- unknown: its reservation
  (:'ca', 'extract', '2026-11-20', 0, null, null, true, null),                        -- from before reservations: $0.05
  (null, 'test', '2026-10-05', 0.05, 500, 'provider', true, '2026-10-05'), (null, 'audio', '2026-10-05', 0.05, 500, 'provider', true, '2026-10-05');
select tests.assert(app.ai_total_spent() = 14.05, 'spent');
update ai_requests set created_at = '2026-01-10', finished_at = '2026-01-10' where kind = 'generate';   -- a year apart: still one total
select tests.assert(app.ai_total_spent() = 14.05, 'over a new year');
:as_jamy
select set_ai_total(100, 'month');
:as_super
select tests.assert(app.ai_total_since() = app.ai_platform_month() and app.ai_total_spent() <= 14.05 - 10, 'by the month, only when a Jamy admin says so');
:as_jamy
select set_ai_total(14.10, 'total');
:as_server
select tests.expect_fail('select claim_calibration_ai(''x/y'', 9000, 4524)', 'overall AI limit');   -- $0.10: calibration asks the same limit
:as_mentor
select tests.expect_fail(format('select claim_ai_request(%L, ''generate'', ''x/y'', 4000, 9000, true)', :'ca'), 'overall AI limit');   -- $0.10
select tests.assert((claim_ai_request(:'ca', 'generate', 'x/y', 4000, 4000, true)) > 0, 'the last $0.05 fits');
select tests.expect_fail(format('select claim_ai_request(%L, ''generate'', ''x/y'', 1, 1, true)', :'ca'), 'overall AI limit');
select tests.expect_fail(format('select claim_ai_once(%L, ''generate'', repeat(''c'', 64), gen_random_uuid(), ''x/y'', 1, 1, true)', :'ca'), 'overall AI limit');
:as_jamy
select tests.expect_fail('select claim_admin_ai_request(''test'', ''x/y'', 1, 1, true)', 'library is switched off');
select tests.expect_fail('select claim_ai_once(null, ''audio'', repeat(''c'', 64), gen_random_uuid(), ''x/y'', 1, 1, true)', 'library is switched off');
select tests.assert(ai_total()->>'library_on' = 'false', 'off until somebody says otherwise');
select set_ai_total(14.10, 'total', true);
select tests.assert(claim_admin_ai_request('test', 'x/y', 1, 1, true) > 0, 'the library has its own budget');
select tests.assert((ai_total()->>'spent_usd')::numeric = 14.10 and (ai_total()->>'unknown_usd')::numeric = 4, 'the page');
:as_super
select app.ai_cost_watch();
select tests.assert(exists (select 1 from ai_alerts where key like 'total:total:%:95' and message like 'All AI together has used $14.10%'), 'an alert');

\echo '90b. who may see and change it; spending from outside; a deleted centre gives nothing back'
:as_owner
select tests.expect_fail('select ai_total()', 'forbidden|permission');
select tests.expect_fail('select set_ai_total(1000, ''total'')', 'forbidden|permission');
select tests.expect_fail('select add_ai_other_spend(-10, ''mine'')', 'forbidden|permission');
select tests.expect_fail('select * from app.ai_total', 'permission denied');
select tests.expect_fail('select finish_ai_once(1, null)', 'permission denied');
select tests.expect_fail('select reconcile_ai_cost(1, 0)', 'permission denied');
select tests.expect_fail('select claim_calibration_ai(''x/y'', 1, 1)', 'permission denied');
:as_jamy
select tests.expect_fail('select set_ai_total(-1, ''total'')', 'limit in US dollars');
select tests.expect_fail('select set_ai_total(null, ''total'')', 'limit in US dollars');
select add_ai_other_spend(2.5, 'calibration, dev split');
:as_super
select tests.assert(app.ai_total_spent() = 16.60, 'with the outside work');
select tests.assert((select count(*) = 1 from audit_log where action = 'ai_other_spend') and (select count(*) >= 2 from audit_log where action = 'ai_total'), 'audited');
delete from ai_requests where center_id = :'ca';
select tests.assert(app.ai_total_spent() = 16.60, 'nothing comes back');
delete from ai_requests where center_id is null;
select tests.assert(app.ai_total_spent() = 16.60, 'and the library stays outside');

-- a lost call's guess is replaced by its real row, not kept beside it; an ordinary deletion is kept
select id as sj from assessment_jobs limit 1 \gset
insert into ai_requests (center_id, kind, job_id, reserved_usd, cost_status, ok, finished_at) select center_id, 'assessment', id, 0.3, 'unknown', false, now() from assessment_jobs where id = :'sj' returning id as lost \gset
update ai_requests set question_id = 'other' where job_id = :'sj' and id <> :lost and question_id is null;
select app.ai_total_spent() as before_settle, (select count(*) from app.ai_other_spend) as kept \gset
select app.settle_lost_call(:'sj', '[{"model": "x/y"}]');
select tests.assert(not exists (select 1 from ai_requests where id = :lost) and app.ai_total_spent() = :before_settle - 0.3 and (select count(*) = :kept from app.ai_other_spend), 'settled, not counted twice');
insert into ai_requests (center_id, kind, reserved_usd, cost_usd, ok, finished_at) values (:'ca', 'generate', 0.3, 0.2, true, now()) returning id as gone \gset
delete from ai_requests where id = :gone;
select tests.assert(app.ai_total_spent() = :before_settle - 0.3 + 0.2, 'after a settlement deletions are kept again');

\echo '90c. the same request twice'
update app.ai_total set cap_usd = 1000;
:as_mentor
select claim_ai_once(:'ca', 'generate', (select a from fp), '11111111-1111-4111-8111-111111111111', 'x/y', 4000, 4000, true) as r1 \gset
select tests.assert((:'r1')::jsonb->>'state' = 'run', 'the first runs');
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), '11111111-1111-4111-8111-111111111111', 'x/y', 4000, 4000, true) = '{"state": "running"}', 'the same attempt waits');
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), gen_random_uuid(), 'x/y', 4000, 4000, true) = '{"state": "running"}', 'another press of the same waits');
select tests.assert(claim_ai_once(:'ca', 'generate', (select b from fp), gen_random_uuid(), 'x/y', 4000, 4000, true)->>'state' = 'run', 'something else runs');
:as_owner
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), '11111111-1111-4111-8111-111111111111', 'x/y', 4000, 4000, true)->>'state' = 'run', 'somebody else''s is their own');
:as_server
select finish_ai_usage(((:'r1')::jsonb->>'id')::bigint, 'x/y', 900, 1500, 0, 0, 0.0031, true, false);
select finish_ai_once(((:'r1')::jsonb->>'id')::bigint, '{"title":"T"}');
:as_mentor
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), '11111111-1111-4111-8111-111111111111', 'x/y', 4000, 4000, true) = '{"state": "done", "result": {"title": "T"}}', 'the lost answer comes back');
select claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true) as r2 \gset
select tests.assert((:'r2')::jsonb->>'state' = 'done', 'a reloaded page (a new attempt) gets the same answer, free');
select claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true, true) as r2 \gset
select tests.assert((:'r2')::jsonb->>'state' = 'run', 'another one, when it is asked for');
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), gen_random_uuid(), 'x/y', 4000, 4000, true)->>'state' = 'running'
  and claim_ai_once(:'ca', 'generate', (select a from fp), gen_random_uuid(), 'x/y', 4000, 4000, true, true)->>'state' = 'running', 'while it is made, nothing else is');
:as_server
-- a failure leaves nothing to replay: the same attempt may run again
select finish_ai_usage(((:'r2')::jsonb->>'id')::bigint, '', 0, 0, 0, 0, null, false, true);
select finish_ai_once(((:'r2')::jsonb->>'id')::bigint, null);
:as_mentor
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true)->>'state' = 'done', 'after a failed new one, the old answer is still there');
select claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true, true) as r3 \gset
select tests.assert((:'r3')::jsonb->>'state' = 'run', 'after a failure');
:as_super
update app.ai_once set created_at = now() - interval '16 minutes' where request_id = ((:'r3')::jsonb->>'id')::bigint;
:as_mentor
select claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true, true) as r4 \gset
select tests.assert((:'r4')::jsonb->>'state' = 'run', 'a server that vanished does not block for ever');
:as_server
select finish_ai_once(((:'r4')::jsonb->>'id')::bigint, '{"title":"T2"}');
:as_mentor
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), '22222222-2222-4222-8222-222222222222', 'x/y', 4000, 4000, true, true)->'result'->>'title' = 'T2', 'the new one is not made twice either');
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), gen_random_uuid(), 'x/y', 4000, 4000, true)->'result'->>'title' = 'T2', 'and is the newest');
:as_super
update app.ai_once set created_at = created_at - interval '25 hours' where result is not null;
:as_mentor
select tests.assert(claim_ai_once(:'ca', 'generate', (select a from fp), gen_random_uuid(), 'x/y', 4000, 4000, true)->>'state' = 'run', 'after a day it is made again');
:as_student
select tests.expect_fail(format('select claim_ai_once(%L, ''generate'', repeat(''a'', 64), gen_random_uuid(), ''x/y'', 1, 1, true)', :'ca'), 'forbidden|permission');
:as_other
select tests.expect_fail(format('select claim_ai_once(%L, ''generate'', repeat(''a'', 64), ''11111111-1111-4111-8111-111111111111'', ''x/y'', 1, 1, true)', :'ca'), 'forbidden|permission');
select tests.expect_fail('select claim_ai_once(null, ''test'', repeat(''a'', 64), gen_random_uuid(), ''x/y'', 1, 1, true)', 'forbidden|permission');
select tests.expect_fail('select * from app.ai_once', 'permission denied');
:as_jamy
select set_ai_total(1000, 'total', true);
select tests.assert(claim_ai_once(null, 'test', (select a from fp), gen_random_uuid(), 'x/y', 1, 1, true)->>'state' = 'run' and claim_ai_once(null, 'test', (select a from fp), gen_random_uuid(), 'x/y', 1, 1, true)->>'state' = 'running', 'the library too');

\echo '90d. an unknown cost is counted at its reservation until the provider''s figure is read'
:as_server
select note_ai_ref(((:'r2')::jsonb->>'id')::bigint, 'gen-123');
select tests.assert((select array_agg(ref) from ai_unknown_costs(10)) = '{gen-123}', 'listed');
select tests.assert(not reconcile_ai_cost(((:'r2')::jsonb->>'id')::bigint, -1) and not reconcile_ai_cost(((:'r2')::jsonb->>'id')::bigint, null), 'not a cost');
select tests.assert(reconcile_ai_cost(((:'r2')::jsonb->>'id')::bigint, 0.0042) and not reconcile_ai_cost(((:'r2')::jsonb->>'id')::bigint, 0), 'once');
select tests.assert(not reconcile_ai_cost(((:'r1')::jsonb->>'id')::bigint, 0), 'a known cost is never changed');
:as_super
select tests.assert((select cost_usd = 0.0042 and cost_status = 'provider' from ai_requests where id = ((:'r2')::jsonb->>'id')::bigint), 'recorded');

\echo '90i. calibration from outside the app is registered, counted and recorded like any call'
select tests.assert((select spent + held from app.ai_platform_spend()) >= 0, 'library spending');
create temp table before90 as select app.ai_total_spent() as total, (select spent + held from app.ai_platform_spend()) as library; grant select on before90 to public;
:as_server
select claim_calibration_ai('x/y', 7500 + 1440, 4524, 1440) as k \gset
:as_super
select tests.assert((select kind = 'calibration' and center_id is null and reserved_usd = 0.06008 from ai_requests where id = :k), 'registered before it is sent');
select tests.assert(app.ai_total_spent() = (select total from before90) + 0.06008, 'counted at once');
:as_server
select finish_ai_usage(:k, 'x/y', 500, 900, 0, 400, 0.0035, true, false);
:as_super
select tests.assert(app.ai_total_spent() = (select total from before90) + 0.0035, 'then at its cost');
select tests.assert((select spent + held from app.ai_platform_spend()) = (select library from before90), 'not from the library''s budget');

\echo '90e. a spoken answer is reserved for as long as its question allows'
select tests.assert(app.ai_speaking_reservation('x/y', gen_random_uuid(), 'q', 0.05) = 0.05 + 125 * 32 * 7 / 1000000.0, 'two minutes when nothing is said');
SQL
echo "90a-90e. the overall limit, the same request twice, unknown costs, speaking reservations"

# 90f. Marking against the overall limit: the job goes back, uses no attempt, and wakes when the limit is raised.
psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "marking and the overall limit"
\set QUIET on
\o /dev/null
\set as_server  'reset role; select tests.login(''''); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
select id as ca from centers where slug = 'alpha' \gset
update centers set assessment_enabled = true where id = :'ca';
update assessment_jobs set status = 'cancelled' where status in ('pending', 'processing');
select s.id as sub from submissions s cross join lateral app.assessment_questions(s.id) x where s.center_id = :'ca' and s.status = 'submitted' limit 1 \gset
delete from assessment_jobs where submission_id = :'sub';
insert into assessment_jobs (center_id, submission_id, input_hash, engine_version) select :'ca', :'sub', 'h', version from assessment_engines where is_current returning id as job, engine_version as ver \gset
select q.id as qid from app.assessment_questions(:'sub') q limit 1 \gset
update app.ai_total set cap_usd = (select app.ai_total_spent()) + 0.06;
:as_server
select token from assessment_claim('x/y', true, 1, 240, array[:'ver']) where job = :'job' \gset
select tests.assert(assessment_input(:'job', :'token') ? 'exam', 'the worker is told which test it is');
select tests.assert(assessment_call_start(:'job', :'token', :'qid', 'x/y', 9000, 3000, true)->>'reason' = 'held', 'a call that does not fit');
:as_super
select tests.assert((select status = 'pending' and hold_reason = 'ai_total' and attempts = 0 and lease_token is null from assessment_jobs where id = :'job'), 'waits');
select tests.assert(not exists (select 1 from ai_requests where job_id = :'job'), 'nothing was registered');
update app.ai_total set cap_usd = (select app.ai_total_spent());
update assessment_jobs set run_after = now(), hold_reason = null where id = :'job';
:as_server
select tests.assert(not exists (select 1 from assessment_claim('x/y', true, 1, 240, array[:'ver'])), 'not even claimed when nothing is left');
:as_super
select tests.assert((select hold_reason = 'ai_total' and run_after > now() + interval '30 minutes' from assessment_jobs where id = :'job'), 'waits again');
-- a call that already happened (an older app reports it afterwards) is always recorded
insert into ai_requests (center_id, kind, job_id, reserved_usd) values (:'ca', 'assessment', :'job', 0.05);
update app.ai_total set cap_usd = 1000;
select tests.assert((select run_after <= now() from assessment_jobs where id = :'job'), 'a higher limit wakes it');
SQL
echo "90f. marking waits for the overall limit without using an attempt, and wakes when it is raised"

# 90g. Races. Ten identical requests at once: one runs. Then twelve different ones by three people: room for four.
CENTER=$(q "select id from centers where slug = 'alpha'")
q "delete from app.ai_once; update ai_requests set created_at = created_at - interval '2 days'; update app.ai_total set cap_usd = 1000" >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do
  psql -qtA -d "$DB" > "$OUT/s$i" 2>&1 <<SQL &
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.3) \g /dev/null
select 'state ' || (claim_ai_once('$CENTER', 'generate', repeat('d', 64), gen_random_uuid(), 'x/y', 4000, 4000, true)->>'state');
SQL
done; wait
[ "$(cat "$OUT"/s* | grep -c '^state run$')" = 1 ] && [ "$(cat "$OUT"/s* | grep -c '^state running$')" = 9 ] || { cat "$OUT"/s*; fail "identical requests"; }
[ "$(q "select count(*) from ai_requests where created_at > now() - interval '1 minute'")" = 1 ] || fail "identical requests were registered more than once"
q "update app.ai_total set cap_usd = (select app.ai_total_spent()) + 0.22" >/dev/null
n=0
for u in a1 a2 a4; do for i in 1 2 3 4; do n=$((n + 1))
  psql -qtA -d "$DB" > "$OUT/t$n" 2>&1 <<SQL &
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000$u","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.3) \g /dev/null
select 'state ' || (claim_ai_once('$CENTER', 'generate', repeat('$i', 64), gen_random_uuid(), 'x/y', 4000, 4000, true)->>'state');
SQL
done; done; wait
got=$(cat "$OUT"/t* | grep -c '^state run$' || true); no=$(cat "$OUT"/t* | grep -c 'overall AI limit' || true)
[ "$got" = 4 ] && [ "$no" = 8 ] || { cat "$OUT"/t*; fail "overall limit race: got=$got refused=$no"; }
[ "$(q "select app.ai_total_spent() <= cap_usd from app.ai_total")" = t ] || fail "the overall limit was passed"
echo "90g. ten identical requests at once: one runs; twelve racing for the last \$0.22: four fit"

# 90h. Applies without 0088 and 0089 too; rollback restores the schema exactly; re-apply.
R=${DB}_rb; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 88 ] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$R" -f "$OUT/base.sql" >/dev/null 2>"$OUT/base.err" || { tail -5 "$OUT/base.err"; fail "0001-0087 do not apply"; }
step() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$1" >/dev/null 2>"$OUT/err" || { cat "$OUT/err"; fail "$2"; }; }
step migrations/$M.sql "0090 on 0087"; step rollback/$M.down.sql "the rollback on 0087"
for f in migrations/0088_*.sql migrations/0089_*.sql; do step "$f" "$f"; done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
step migrations/$M.sql "0090 does not apply"
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public')
  and (p.proname in ('finish_ai_once', 'note_ai_ref', 'ai_unknown_costs', 'reconcile_ai_cost', 'claim_calibration_ai', 'ai_counted', 'ai_speaking_reservation') or p.proname like 'ai_total\_%')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
[ -z "$open" ] || fail "internal functions are open: $open"
step rollback/$M.down.sql "the rollback does not run"
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0089 schema"; fi
step migrations/$M.sql "re-applying 0090 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "90h. applies on 0087 and on 0089; rollback restores the 0089 schema exactly; re-apply works"
