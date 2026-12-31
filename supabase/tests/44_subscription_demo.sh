#!/usr/bin/env bash
# 0087: subscription states and limits, manual payments, the AI plan that
# follows, onboarding, demo workspaces (and that deleting one cannot touch a
# real centre), and the rollback. Runs on its own copy of the database that
# 10_access_and_flows.sql left behind.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-linguabc_test}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

cat > "$OUT/roles.sql" <<'SQL'
\set QUIET on
\o /dev/null
\set as_owner    'reset role; select tests.login(''a1''); set role authenticated;'
\set as_admin    'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_parent   'reset role; select tests.login(''a6''); set role authenticated;'
\set as_ownerB   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_jamy     'reset role; select tests.login(''d1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set su          'reset role;'
select id as a from centers where slug = 'alpha' \gset
select id as b from centers where slug = 'beta' \gset
select id as br from branches where center_id = :'a' order by created_at limit 1 \gset
select app.center_today(:'a') as today \gset
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000d1') on conflict do nothing;
SQL

psql -q -v ON_ERROR_STOP=1 -d "$DB" -v roles="$OUT/roles.sql" <<'SQL'
\i :roles
create function tests.state(p uuid) returns text language sql security definer as $$ select state from app.subscription_state(p) $$;
grant execute on function tests.state(uuid) to authenticated;

-- ---------- nothing ships, and without a row nothing changes
select tests.expect_count('select * from subscription_plans', 0);
select tests.expect_count('select * from center_subscriptions', 0);
:as_owner select tests.assert((subscription_view(:'a')->>'state') is null, 'not set');
insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'Before Any Plan', 'active');
select * from invite_member(:'a', 'mentor', 'Before Any Plan');

-- ---------- only Jamy admins define plans, set subscriptions, record money, make demos
\set refused_jamy 'select tests.expect_fail($$select platform_save_plan(''x'', ''X'', 1, null, null, true)$$, :''why''); select tests.expect_fail(format($$select platform_set_subscription(%L, null, true, tests.today(), tests.today() + 30)$$, :''a''), :''why''); select tests.expect_fail(format($$select platform_record_subscription_payment(%L, 1000, 1, tests.today())$$, :''a''), :''why''); select tests.expect_fail(format($$select platform_remove_subscription(%L)$$, :''a''), :''why''); select tests.expect_fail(format($$select platform_correct_subscription_payment(%L, ''wrong'')$$, :''a''), :''why''); select tests.expect_fail($$select platform_centers()$$, :''why''); select tests.expect_fail($$select platform_create_demo(''Mine'')$$, :''why''); select tests.expect_fail(format($$select platform_reset_demo(%L)$$, :''a''), :''why''); select tests.expect_fail(format($$select platform_delete_demo(%L)$$, :''a''), :''why'');'
\set why forbidden
:as_owner   :refused_jamy
:as_admin   :refused_jamy
:as_acad    :refused_jamy
:as_mentor  :refused_jamy
:as_student :refused_jamy
:as_parent  :refused_jamy
:as_ownerB  :refused_jamy
\set why 'permission denied'
:as_anon    :refused_jamy
select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'permission denied');
select tests.expect_fail(format($$select onboarding_status(%L)$$, :'a'), 'permission denied');

-- ---------- plans, a trial, a payment
:as_jamy
select tests.expect_fail($$select platform_save_plan('Bad Code', 'X', 1, null, null, true)$$, 'plan code');
select tests.expect_fail($$select platform_save_plan('x', 'X', -1, null, null, true)$$, 'whole UZS');
select tests.expect_fail($$select platform_save_plan('x', 'X', null, null, null, true)$$, 'whole UZS');
select tests.expect_fail($$select platform_save_plan('x', 'X', 1, 0, null, true)$$, 'above 0');
select tests.expect_fail($$select platform_save_plan('x', 'X', 1, null, 'nope', true)$$, 'no AI plan');
select set_ai_plan('t44-ai', 'Test AI', 5, 50, 3, false);
select platform_save_plan('t44', 'Test plan', 1000000, null, 't44-ai', true);
select platform_save_plan('t44-old', 'Old plan', 1, null, null, false);
select tests.expect_fail(format($$select platform_set_subscription(%L, null, false, tests.today(), tests.today() + 30)$$, :'a'), 'Choose a plan');
select tests.expect_fail(format($$select platform_set_subscription(%L, 't44-old', false, tests.today(), tests.today() + 30)$$, :'a'), 'not offered');
select tests.expect_fail(format($$select platform_set_subscription(%L, 't44', false, tests.today(), tests.today() - 1)$$, :'a'), 'last day');
select tests.expect_fail(format($$select platform_set_subscription(gen_random_uuid(), 't44', false, tests.today(), tests.today() + 9)$$), 'forbidden');
select platform_set_subscription(:'b', null, true, :'today', :'today'::date + 14, 'two weeks');
select tests.assert(tests.state(:'b') = 'trial' and tests.state(:'a') is null, 'a trial without a plan, for B only');
select tests.expect_fail(format($$select platform_record_subscription_payment(%L, 1000, 1, tests.today())$$, :'b'), 'plan first');
select platform_set_subscription(:'a', 't44', true, :'today', :'today'::date + 9);
select tests.assert(tests.state(:'a') = 'trial', 'trial of a plan');
select platform_record_subscription_payment(:'a', 3000000, 3, :'today', 'cash') as pay \gset
select tests.assert(tests.state(:'a') = 'active', 'a payment makes the trial a plan');
:su select tests.assert((select period_end = ((:'today'::date + 10) + interval '3 months')::date - 1 and period_start = :'today'::date + 10 and not is_trial from center_subscriptions where center_id = :'a'),
  'three whole months after the trial''s last day');
:as_jamy
select tests.expect_fail(format($$select platform_record_subscription_payment(%L, 0, 1, tests.today())$$, :'a'), 'whole UZS');
select tests.expect_fail(format($$select platform_record_subscription_payment(%L, -5, 1, tests.today())$$, :'a'), 'whole UZS');
select tests.expect_fail(format($$select platform_record_subscription_payment(%L, 10, 37, tests.today())$$, :'a'), '1 to 36');
select tests.expect_fail(format($$select platform_record_subscription_payment(%L, 10, 1, tests.today() + 3)$$, :'a'), 'not in the future');

-- append-only, even for the table's owner; a mistake is taken back once
:su
select tests.expect_fail(format($$update subscription_payments set amount = 1 where id = %L$$, :'pay'), 'append-only');
select tests.expect_fail(format($$delete from subscription_payments where id = %L$$, :'pay'), 'append-only');
:as_jamy
select tests.expect_fail(format($$select platform_correct_subscription_payment(%L, '')$$, :'pay'), 'what was wrong');
select platform_correct_subscription_payment(:'pay', 'typed twice') as cor \gset
select tests.expect_fail(format($$select platform_correct_subscription_payment(%L, 'again')$$, :'pay'), 'already corrected');
select tests.expect_fail(format($$select platform_correct_subscription_payment(%L, 'again')$$, :'cor'), 'already corrected');
:su select tests.assert((select sum(amount) = 0 and count(*) = 2 from subscription_payments where center_id = :'a'), 'taken back');
select tests.assert((select count(*) from audit_log where table_name = 'subscription_payments' and center_id = :'a' and actor_user_id::text like '%d1') = 2, 'audited');

-- ---------- the AI plan follows, through the existing limits; own limits stay
select tests.assert((select plan_code = 't44-ai' and valid_until = ((select period_end from center_subscriptions where center_id = :'a') + 8)::timestamp at time zone 'Asia/Tashkent'
  from center_ai_limits where center_id = :'a'), 'the AI plan is set, up to the end of grace');
select tests.assert((select e.budget_usd is not distinct from case when l.no_budget_cap then null else coalesce(l.monthly_budget_usd, 3) end from app.ai_limits(:'a') e, center_ai_limits l where l.center_id = :'a'), 'with its budget, or the centre''s own');
update center_ai_limits set monthly_budget_usd = 1, no_budget_cap = false, features = '{generate}' where center_id = :'a';
:as_jamy select platform_record_subscription_payment(:'a', 1000000, 1, :'today');
:su select tests.assert((select monthly_budget_usd = 1 and features = '{generate}' and not no_budget_cap from center_ai_limits where center_id = :'a'), 'a payment never loosens a centre''s own AI budget');
select tests.assert(not exists (select 1 from center_ai_limits where center_id = :'b' and plan_code = 't44-ai'), 'B has no AI from it');

-- ---------- who sees what
:as_owner
select tests.assert((subscription_view(:'a')->'plan'->>'monthly_price')::bigint = 1000000 and jsonb_array_length(subscription_view(:'a')->'payments') = 3, 'the owner sees price and payments');
select tests.expect_fail(format($$select subscription_view(%L)$$, :'b'), 'forbidden');
select tests.expect_fail('select * from center_subscriptions', 'permission denied');
select tests.expect_fail('select * from subscription_payments', 'permission denied');
select tests.expect_fail('select * from subscription_plans', 'permission denied');
select tests.expect_fail(format($$insert into center_subscriptions (center_id, is_trial, period_start, period_end) values (%L, true, tests.today(), tests.today() + 999)$$, :'a'), 'permission denied');
:as_admin
select tests.assert(subscription_view(:'a')->>'state' = 'active' and not subscription_view(:'a') ? 'plan' and not subscription_view(:'a') ? 'payments', 'the admin sees the state, not the money');
:as_acad    select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'forbidden');
:as_mentor  select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'forbidden');
:as_student select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'forbidden');
:as_parent  select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'forbidden');
:as_ownerB  select tests.expect_fail(format($$select subscription_view(%L)$$, :'a'), 'forbidden');

-- ---------- by date: last day, grace, expired
:su update center_subscriptions set period_start = :'today'::date - 60, period_end = :'today' where center_id = :'a';
select tests.assert(tests.state(:'a') = 'active', 'the last day still counts');
update center_subscriptions set period_end = :'today'::date - 1 where center_id = :'a';
select tests.assert(tests.state(:'a') = 'grace', 'the day after: grace');
update center_subscriptions set period_end = :'today'::date - 7 where center_id = :'a';
select tests.assert(tests.state(:'a') = 'grace', 'the seventh day: grace');
:as_admin insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'In Grace', 'active');
:su update center_subscriptions set period_end = :'today'::date - 8 where center_id = :'a';
select tests.assert(tests.state(:'a') = 'expired', 'the eighth day: expired');

-- expired refuses three things, for every way in
:as_admin
select tests.expect_fail(format($$insert into students (center_id, branch_id, full_name, status) values (%L, %L, 'Too Late', 'active')$$, :'a', :'br'), 'has ended');
select tests.expect_fail(format($$insert into students (center_id, branch_id, full_name, status) values (%L, %L, 'Too Late', 'lead')$$, :'a', :'br'), 'has ended');
select tests.expect_fail(format($$select * from invite_member(%L, 'mentor', 'Too Late')$$, :'a'), 'has ended');
:su
select tests.expect_fail(format($$insert into groups (center_id, branch_id, course_id, name, capacity) select center_id, branch_id, course_id, 'Too late', 5 from groups where center_id = %L limit 1$$, :'a'), 'has ended');
-- and nothing else: reading, editing, attendance, lessons, money, sign-in
:as_admin
select tests.assert((select count(*) from students where center_id = :'a') > 5, 'students are read as before');
select tests.assert((select count(*) from invoice_balances where center_id = :'a') > 5, 'money is read as before');
update students set notes = 'edited while expired' where full_name = 'In Grace';
select tests.assert((select notes from students where full_name = 'In Grace') = 'edited while expired', 'and edited');
insert into rooms (center_id, branch_id, name, capacity) values (:'a', :'br', 'While expired', 5);
:su
select g.id as grp, g.mentor_id as gm, e.student_id as st from groups g join enrollments e on e.group_id = g.id and e.status = 'active' join memberships m on m.id = g.mentor_id
 where g.center_id = :'a' and g.status = 'active' and m.user_id::text like '%a4' limit 1 \gset
-- between midnight and 05:00 in Tashkent UTC is still on the day before the student joined
update enrollments set start_date = start_date - 1 where group_id = :'grp';
insert into lessons (center_id, group_id, mentor_id, starts_at, ends_at) values (:'a', :'grp', :'gm', now() - interval '3 minutes', now() - interval '1 minute') returning id as lesson \gset
:as_mentor select mark_attendance(:'lesson', jsonb_build_array(jsonb_build_object('student_id', :'st', 'status', 'present')));
:as_student select tests.assert((select count(*) from students) = 1, 'the student portal opens');
:as_parent select tests.assert((select count(*) from students) >= 1, 'the parent portal opens');
:as_ownerB insert into branches (center_id, name) values (:'b', 'B while A is expired');
:su select tests.assert((select count(*) from memberships where center_id = :'a' and status = 'active') > 3, 'nobody lost access');

-- a payment after expiry starts today
:as_jamy select platform_record_subscription_payment(:'a', 1000000, 1, :'today');
:su select tests.assert((select period_start = :'today' and period_end = (:'today'::date + interval '1 month')::date - 1 from center_subscriptions where center_id = :'a'), 'a new period from today');
:as_admin insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'Renewed', 'active');

-- ---------- student limit: active students only, on creation and on return
:su select count(*) as n from students where center_id = :'a' and status = 'active' \gset
:as_jamy select platform_save_plan('t44', 'Test plan', 1000000, :n + 1, 't44-ai', true);
:as_admin
insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'Last Place', 'active');
select tests.expect_fail(format($$insert into students (center_id, branch_id, full_name, status) values (%L, %L, 'One Too Many', 'active')$$, :'a', :'br'), 'limit of active students');
insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'Waiting', 'paused');
:su select tests.expect_fail($$update students set status = 'active' where full_name = 'Waiting'$$, 'limit of active students');
update students set status = 'paused' where full_name = 'Last Place';
update students set status = 'active' where full_name = 'Waiting';
-- a smaller limit takes nobody away
:as_jamy select platform_save_plan('t44', 'Test plan', 1000000, 1, 't44-ai', true);
:as_admin select tests.assert((select count(*) from students where center_id = :'a' and status = 'active') > 1, 'nobody is removed');
update students set notes = 'over the limit' where full_name = 'Waiting';

-- ---------- back to not set
:as_jamy select platform_remove_subscription(:'a');
:as_admin insert into students (center_id, branch_id, full_name, status) values (:'a', :'br', 'No Limits Again', 'active');
:as_owner select tests.assert(jsonb_array_length(subscription_view(:'a')->'payments') = 4, 'payments stay');

-- ---------- onboarding
:as_ownerB select tests.assert((onboarding_status(:'b')->>'branch')::boolean and not (onboarding_status(:'b')->>'attendance')::boolean and not (onboarding_status(:'b')->>'dismissed')::boolean, 'B just began');
select tests.expect_fail(format($$select onboarding_status(%L)$$, :'a'), 'forbidden');
select tests.expect_fail(format($$select dismiss_onboarding(%L)$$, :'a'), 'forbidden');
select dismiss_onboarding(:'b');
select tests.assert((onboarding_status(:'b')->>'dismissed')::boolean, 'dismissed');
:as_admin select tests.assert(not (onboarding_status(:'a')->>'dismissed')::boolean and (onboarding_status(:'a')->>'attendance')::boolean and (onboarding_status(:'a')->>'group')::boolean, 'A''s own');
:as_acad   select tests.expect_fail(format($$select onboarding_status(%L)$$, :'a'), 'forbidden');
:as_mentor select tests.expect_fail(format($$select dismiss_onboarding(%L)$$, :'a'), 'forbidden');
SQL
echo "87a. subscription: states by date, limits, payments, AI plan, onboarding, who may do what"

# 87b. Ten new students at once, two places left.
psql -q -v ON_ERROR_STOP=1 -d "$DB" -v roles="$OUT/roles.sql" >/dev/null <<'SQL'
\i :roles
select count(*) as n from students where center_id = :'a' and status = 'active' \gset
:as_jamy select platform_save_plan('t44', 'Test plan', 1000000, :n + 2, null, true);
select platform_set_subscription(:'a', 't44', false, :'today', :'today'::date + 30);
SQL
for i in $(seq 1 10); do
  psql -qtA -d "$DB" > "$OUT/r$i" 2>&1 <<SQL &
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', false) \g /dev/null
set role authenticated;
insert into students (center_id, branch_id, full_name, status) select c.id, b.id, 'Race $i', 'active' from centers c join branches b on b.center_id = c.id where c.slug = 'alpha' order by b.created_at limit 1 returning 'added';
SQL
done; wait
ok=$(cat "$OUT"/r* | grep -c '^added' || true); no=$(cat "$OUT"/r* | grep -c 'limit of active students' || true)
[ "$ok" = 2 ] && [ "$no" = 8 ] || { cat "$OUT"/r*; fail "student limit race: added=$ok refused=$no"; }
echo "87b. ten racing students, two places: two added, eight refused"

# 87c. Demo workspaces.
psql -q -v ON_ERROR_STOP=1 -d "$DB" -v roles="$OUT/roles.sql" <<'SQL'
\i :roles
-- every row of every table that is not the demo's (the audit log only grows, and is compared for what was there)
create function tests.fingerprint(p_demos uuid[]) returns table (tbl text, n bigint, h text) language plpgsql security definer as $$
declare r record; v_where text;
begin
  for r in select c.relname, exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'center_id' and not a.attisdropped) as scoped
             from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1 loop
    v_where := case when r.relname = 'centers' then 'not (id = any ($1))'
                    when r.scoped then 'center_id is null or not (center_id = any ($1))' else 'true or $1 is null' end;
    tbl := r.relname;
    execute format('select count(*), md5(coalesce(string_agg(md5(x::text), '''' order by md5(x::text)), '''')) from (select * from public.%I where %s) x', r.relname, v_where) into n, h using p_demos;
    return next;
  end loop;
end $$;
create table tests.before as select * from tests.fingerprint('{}');
:as_jamy select (platform_centers()->'totals')::text as totals \gset
select jsonb_array_length(platform_ai_usage(tests.today() - 30, tests.today())) as ai_rows \gset

select platform_create_demo('Show me') as d \gset
select platform_create_demo() as d2 \gset
select tests.expect_fail($$select platform_create_demo('x')$$, '2 to 100');
:su
select tests.assert((select is_demo and slug like 'demo-%' from centers where id = :'d'), 'flagged');
select tests.assert((select count(distinct role) from memberships where center_id = :'d' and user_id::text like '%d1' and status = 'active') = 4, 'owner, admin, academic manager and mentor');
select tests.assert((select bool_and(n > 0) from (values
  ((select count(*) from branches where center_id = :'d')), ((select count(*) from groups where center_id = :'d')), ((select count(*) from lessons where center_id = :'d' and starts_at > now())),
  ((select count(*) from students where center_id = :'d')), ((select count(*) from attendance_records where center_id = :'d')), ((select count(*) from invoices where center_id = :'d')),
  ((select count(*) from payments where center_id = :'d')), ((select count(*) from submissions where center_id = :'d' and status = 'submitted')), ((select count(*) from mock_results where center_id = :'d' and released_at is not null)),
  ((select count(*) from leads where center_id = :'d')), ((select count(*) from expenses where center_id = :'d')), ((select count(*) from chat_messages where center_id = :'d'))) v(n)), 'filled');
select tests.assert((select bool_and(full_name like '%(demo)') and bool_and(phone like '+998 00 000 %') from students where center_id = :'d'), 'clearly fictional');
select tests.assert((select bool_and(paid <= amount) from invoice_balances where center_id = :'d'), 'no invoice is overpaid');
select tests.assert(not exists (select 1 from memberships where center_id = :'d' and status = 'invited' and (invite_code is not null or email is not null)), 'nobody can join as a fictional mentor');

-- the owner of the demo sees it; people of real centres do not
:as_jamy  select tests.assert((select count(*) from students where center_id = :'d') = 28, 'the Jamy admin works in it');
select tests.assert((subscription_view(:'d')->>'demo')::boolean and subscription_view(:'d')->>'state' is null, 'shown as a demo');
:as_owner select tests.expect_count(format($$select * from students where center_id = %L$$, :'d'), 0);
:as_ownerB select tests.expect_count(format($$select * from payments where center_id = %L$$, :'d'), 0);

-- not in the totals, no subscription
:as_jamy select tests.assert(platform_centers()->'totals' = :'totals'::jsonb, 'demos are not in the totals');
select tests.assert(jsonb_array_length(platform_ai_usage(tests.today() - 30, tests.today())) = :ai_rows, 'nor on the AI page');
select tests.expect_fail(format($$select platform_set_subscription(%L, 't44', false, tests.today(), tests.today() + 9)$$, :'d'), 'no subscription');

-- no paid AI: not even with a default plan and an AI plan of its own
:su
select tests.assert(app.ai_blocked(:'d', 'assessment') = 'no_plan', 'no AI by default');
:as_jamy select save_center_ai_plan(:'d', 't44-ai', null, null, null, false, false, '{assessment,generate,audio}', null);
:su select coalesce(default_plan_code, '') as dp from ai_limit_defaults \gset
update ai_limit_defaults set default_plan_code = 't44-ai';
select tests.assert(app.ai_blocked(:'d', 'assessment') = 'no_plan' and app.ai_blocked(:'d', 'generate') = 'no_plan' and app.ai_blocked(:'d', 'audio') = 'no_plan', 'a demo has no paid AI whatever its plan');
select tests.assert(app.ai_blocked(:'b', 'assessment') is null, 'while a real centre has the default plan');
:as_jamy select tests.expect_fail(format($$select claim_ai_request(%L, 'generate', 'test/model', 100, 100)$$, :'d'), 'plan');
:su select tests.assert(not exists (select 1 from ai_requests where center_id = :'d'), 'no AI request');
update ai_limit_defaults set default_plan_code = nullif(:'dp', '');

-- no Telegram: no link, and no message even if a link existed
:as_jamy select tests.expect_fail(format($$select issue_telegram_link(%L)$$, (select id from guardians where center_id = :'d' limit 1)), 'does not send Telegram');
:su
insert into telegram_links (center_id, membership_id, telegram_user_id, chat_id) select :'d', id, 440044, 440044 from memberships where center_id = :'d' and role = 'owner';
insert into notifications (center_id, recipient_id, channel, status, title, data) select :'d', id, 'in_app', 'sent', 'Hello', '{"kind": "announcement"}' from memberships where center_id = :'d' and role = 'owner';
select tests.assert(not exists (select 1 from telegram_outbox where center_id = :'d'), 'nothing is queued for Telegram');

-- nobody turns a real centre into a demo, or a demo into a real one
select tests.expect_fail(format($$update centers set is_demo = true where id = %L$$, :'a'), 'cannot become a demo');
select tests.expect_fail(format($$update centers set is_demo = false where id = %L$$, :'d'), 'cannot become a demo');

-- resetting and deleting: Jamy admins only, and never a real centre
\set why forbidden
\set refused 'select tests.expect_fail(format($$select platform_reset_demo(%L)$$, :''d''), :''why''); select tests.expect_fail(format($$select platform_delete_demo(%L)$$, :''d''), :''why''); select tests.expect_fail(format($$select app.demo_wipe(%L)$$, :''d''), ''permission denied'');'
:as_owner :refused
:as_admin :refused
:as_acad :refused
:as_mentor :refused
:as_student :refused
:as_parent :refused
:as_ownerB :refused
\set why 'permission denied'
:as_anon :refused
:as_jamy
select tests.expect_fail(format($$select platform_delete_demo(%L)$$, :'a'), 'not a demo');
select tests.expect_fail(format($$select platform_reset_demo(%L)$$, :'a'), 'not a demo');
select tests.expect_fail(format($$select platform_delete_demo(%L)$$, :'b'), 'not a demo');
select tests.expect_fail($$select platform_delete_demo(gen_random_uuid())$$, 'not a demo');
select tests.expect_fail($$select platform_delete_demo(null)$$, 'not a demo');
:su
select tests.expect_fail(format($$select app.demo_wipe(%L)$$, :'a'), 'not a demo');
-- the switches the deletion uses open nothing for a real centre, whoever sets them
select set_config('app.demo_wipe', :'a', false), set_config('app.cleanup', 'on', false);
select tests.expect_fail(format($$delete from payments where center_id = %L$$, :'a'), 'append-only');
select tests.expect_fail(format($$delete from expenses where center_id = %L$$, :'a'), 'never deleted|void');
select tests.expect_fail(format($$delete from payments where center_id = %L$$, :'d'), 'append-only');
select set_config('app.demo_wipe', :'d', false);
select tests.expect_fail(format($$delete from payments where center_id = %L$$, :'a'), 'append-only');
select tests.expect_fail(format($$update payments set amount = 1 where center_id = %L$$, :'d'), 'append-only');
select tests.expect_fail(format($$delete from audit_log where center_id = %L$$, :'d'), 'append-only');
select set_config('app.demo_wipe', '', false), set_config('app.cleanup', '', false);
select tests.expect_fail(format($$delete from payments where center_id = %L$$, :'d'), 'append-only');

-- reset: people work in it first; it comes back as on the first day
:as_jamy
insert into students (center_id, branch_id, full_name, status) select center_id, id, 'Added by hand', 'active' from branches where center_id = :'d' limit 1;
select * from record_payment((select id from invoice_balances where center_id = :'d' and balance > 0 limit 1), 1000, 'cash');
select platform_reset_demo(:'d');
:su
select tests.assert((select count(*) from students where center_id = :'d') = 28 and (select is_demo from centers where id = :'d') and not exists (select 1 from telegram_links where center_id = :'d'), 'reset');
select tests.assert((select count(*) from memberships where center_id = :'d' and user_id::text like '%d1' and status = 'active') = 4, 'the same owner');

-- delete one: it is gone, the other demo is untouched
create table tests.d2 as select * from tests.fingerprint(array[:'d']::uuid[]);
:as_jamy select platform_delete_demo(:'d');
:su
select tests.assert(not exists (select 1 from centers where id = :'d') and not exists (select 1 from students where center_id = :'d') and not exists (select 1 from payments where center_id = :'d'), 'deleted');
select tests.expect_count(format($$select b.tbl from tests.d2 b join tests.fingerprint(array[%L]::uuid[]) n using (tbl) where (b.n, b.h) is distinct from (n.n, n.h) and tbl <> 'audit_log'$$, :'d'), 0);
:as_jamy select platform_delete_demo(:'d2');
select tests.expect_fail(format($$select platform_delete_demo(%L)$$, :'d2'), 'not a demo');
:su
-- and everything of the real centres, in every table, is exactly as before the first demo
select tests.expect_count($$select b.tbl from tests.before b full join tests.fingerprint('{}') n using (tbl) where (b.n, b.h) is distinct from (n.n, n.h) and tbl <> 'audit_log'$$, 0);
select tests.assert((select count(*) from tests.before) = (select count(*) from pg_tables where schemaname = 'public') and (select n from tests.before where tbl = 'payments') > 10, 'the comparison looked at the data');
select tests.assert((select n from tests.fingerprint('{}') where tbl = 'audit_log') >= (select n from tests.before where tbl = 'audit_log'), 'the audit log only grew');
SQL
echo "87c. demo: filled, silent, uncounted; reset and delete touch no row of any other centre"

# 87d. Rollback restores the 0086 schema; re-apply. It refuses while a demo exists.
R=${DB}_rb87
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 87 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>"$OUT/base" || { cat "$OUT/base"; fail "$n does not apply"; }
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0087_subscription_onboarding_demo
up() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0087 does not apply ($1)"; }; }
down() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down"; }
up first
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app', 'public') and (p.proname ~ 'demo|subscription|onboarding' or p.proname in ('platform_save_plan', 'platform_centers'))
    and (has_function_privilege('anon', p.oid, 'execute') or (n.nspname = 'app' and has_function_privilege('authenticated', p.oid, 'execute')))")
[ -z "$open" ] || fail "internal functions are open: $open"
psql -q -d "$R" -c "insert into centers (name, slug, is_demo) values ('Left over', 'demo-x', true)"
down && fail "the rollback ran with a demo in place"
grep -q 'delete the demo workspaces first' "$OUT/down" || { cat "$OUT/down"; fail "wrong refusal"; }
psql -q -d "$R" -c "delete from centers where slug = 'demo-x'"
down || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0086 schema"; fi
up again
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "87d. rollback restores the 0086 schema exactly; re-apply works"
