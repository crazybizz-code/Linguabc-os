#!/usr/bin/env bash
# 0096: a lesson marked, corrected or taken back after its month's payroll was
# approved is paid (or taken off) in the next open month, exactly once, also
# with several people at it at the same time; and the rollback. Own copy of
# the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0096_late_pay.sql; R=rollback/0096_late_pay.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0096 behaviour"
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''81''); set role authenticated;'
\set as_admin  'reset role; select tests.login(''82''); set role authenticated;'
\set as_acad   'reset role; select tests.login(''83''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''84''); set role authenticated;'
\set as_second 'reset role; select tests.login(''85''); set role authenticated;'
\set as_pupil  'reset role; select tests.login(''86''); set role authenticated;'
\set as_other  'reset role; select tests.login(''b1''); set role authenticated;'
\set as_server 'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
set client_min_messages = warning;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, u || '@late.uz' from generate_series(81, 86) u;
insert into centers (name, slug) values ('Late', 'late') returning id as c \gset
create table tests.who (u text, role member_role, id uuid default gen_random_uuid());
insert into tests.who (u, role) values ('81', 'owner'), ('82', 'admin'), ('83', 'academic_manager'), ('84', 'mentor'), ('85', 'mentor'), ('86', 'student');
insert into memberships (id, center_id, user_id, role, status, full_name) select id, :'c', ('00000000-0000-0000-0000-0000000000' || u)::uuid, role, 'active', u from tests.who;
select id as t1 from tests.who where u = '84' \gset
select id as t2 from tests.who where u = '85' \gset
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code, default_monthly_fee) values (:'c', 'K', 'LATE', 400000) returning id as k \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, start_date) values (:'c', :'b', :'k', :'t1', 'Lessons', '2025-01-01') returning id as g1 \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, start_date) values (:'c', :'b', :'k', :'t2', 'Shares', '2025-01-01') returning id as g2 \gset
insert into students (center_id, full_name, membership_id) select :'c', 'Pupil 1', id from tests.who where u = '86' returning id as s1 \gset
insert into students (center_id, full_name) values (:'c', 'Pupil 2') returning id as s2 \gset
insert into students (center_id, full_name) values (:'c', 'Pupil 3') returning id as s3 \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, start_date) select :'c', s, g, 400000, '2025-01-01' from unnest(array[:'s1', :'s2', :'s3']::uuid[]) s, unnest(array[:'g1', :'g2']::uuid[]) g;
-- January to April 2025, in Tashkent
create function tests.lesson(g uuid, m uuid, at timestamp, st lesson_status default 'scheduled') returns uuid language sql as $$
  insert into lessons (center_id, group_id, mentor_id, starts_at, ends_at, status) select center_id, g, m, at at time zone 'Asia/Tashkent', (at + interval '1 hour') at time zone 'Asia/Tashkent', st from groups where id = g returning id $$;
create function tests.mark(l uuid, s uuid, v text default 'present') returns int language sql as $$ select mark_attendance(l, jsonb_build_array(jsonb_build_object('student_id', s, 'status', v))) $$;
create function tests.due(p_member uuid, p_month date) returns bigint language sql security definer as $$ select coalesce(sum(amount), 0)::bigint from public.pay_adjustments where member_id = p_member and month = p_month and late_month is not null and voided_at is null $$;
create function tests.n(p_center uuid) returns bigint language sql security definer as $$ select count(*) from public.pay_adjustments where center_id = p_center and late_month is not null $$;
grant execute on all functions in schema tests to authenticated, service_role;
-- January: each group had two lessons, one marked in time; 23:30 on the 31st is still January there
select tests.lesson(:'g1', :'t1', '2025-01-08 10:00') as a1 \gset
select tests.lesson(:'g1', :'t1', '2025-01-31 23:30') as a2 \gset
select tests.lesson(:'g1', null, '2025-01-20 10:00') as a3 \gset
select tests.lesson(:'g2', :'t2', '2025-01-09 10:00') as b1 \gset
select tests.lesson(:'g2', :'t2', '2025-01-16 10:00') as b2 \gset
select tests.lesson(:'g1', :'t1', '2025-02-05 10:00') as f1 \gset
:as_owner
select set_payroll_enabled(:'c', true);
select set_pay_rule(:'c', :'t1', 'per_lesson', '2025-01-01', p_rate => 50000);
select set_pay_rule(:'c', :'t2', 'per_student', '2025-01-01', p_base => 700000, p_rate => 90000, p_student_count => 'by_lessons');
-- a dearer rule from February must not price a January lesson
select set_pay_rule(:'c', :'t1', 'per_lesson', '2025-02-01', p_rate => 80000);
select set_pay_rule(:'c', :'t1', 'per_lesson', '2025-01-01', 1000000, 60000, p_group => :'g2');
:as_admin
select tests.mark(:'a1', :'s1');
select mark_attendance(:'b1', jsonb_build_array(jsonb_build_object('student_id', :'s1', 'status', 'present'), jsonb_build_object('student_id', :'s2', 'status', 'present'), jsonb_build_object('student_id', :'s3', 'status', 'absent')));
select tests.assert(tests.n(:'c') = 0, 'nothing is late while the month is open');
:as_owner
select approve_payroll(:'c', '2025-01-01');
:as_super
create table tests.slips as select * from payslips where center_id = :'c';
create function tests.untouched(c uuid) returns boolean language sql security definer as $$
  select not exists ((select * from tests.slips except select * from public.payslips where center_id = c) union all (select * from public.payslips where center_id = c and month = '2025-01-01' except select * from tests.slips))
     and (select sum(e.amount) from public.expenses e where e.center_id = c and e.description like 'Salary 2025-01%') = (select sum(amount) from tests.slips) $$;
grant execute on all functions in schema tests to authenticated;
select tests.assert((select string_agg(full_name || ' ' || amount, ', ' order by full_name) from tests.slips) = '84 50000, 85 880000', 'January as approved: ' || (select string_agg(full_name || ' ' || amount, ', ' order by full_name) from tests.slips));

\echo '96a. marked late: paid once, in the open month, at the price of its own month, saying why'
:as_mentor
select tests.mark(:'a2', :'s1');
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000 and tests.n(:'c') = 1, 'one lesson at January''s 50,000');
:as_owner
select tests.assert((select late_month = '2025-01-01' and late_days = array['2025-01-31'::date] and late_group_id = :'g1' and late_cause = 'marked' and month = '2025-02-01'
    and created_by = :'t1' and reason = 'Lesson of 2025-01-31 in Lessons marked after the payroll of 2025-01 was approved' from pay_adjustments where late_month is not null), 'the lesson''s date, its month, who and why');
:as_mentor
-- the same again, a correction, another pupil: the lesson is still one lesson
select tests.mark(:'a2', :'s1'), tests.mark(:'a2', :'s1', 'absent'), tests.mark(:'a2', :'s2'), tests.mark(:'a2', :'s1');
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000 and tests.n(:'c') = 1, 'paid once however often it is saved');
:as_mentor
select payroll_month(:'c', '2025-02-01') as pm \gset
select tests.assert(jsonb_array_length(:'pm'::jsonb->'lines') = 1 and (:'pm'::jsonb#>>'{lines,0,adjustments}')::bigint = 50000
  and :'pm'::jsonb#>>'{lines,0,adjustment_list,0,late_month}' = '2025-01-01' and :'pm'::jsonb#>>'{lines,0,adjustment_list,0,late_days,0}' = '2025-01-31' and :'pm'::jsonb#>>'{lines,0,adjustment_list,0,late_group}' = 'Lessons', 'the teacher sees it in the draft, with its date');
-- a lesson without a teacher of its own belongs to the group's teacher
:as_admin
select tests.mark(:'a3', :'s2');
select tests.assert(tests.due(:'t1', '2025-02-01') = 100000, 'the group''s teacher');
-- an open month needs nothing of the kind
select tests.mark(:'f1', :'s1');
select tests.assert(tests.n(:'c') = 2 and tests.untouched(:'c'), 'February is worked out live; January''s payslips and salaries stand');

\echo '96b. pay by share of lessons attended: every correction, up and down, to the sum it should be'
-- January was 1 + 1 + 0 = 2.00 pupils; b2 with s1 present: 1 + 0.5 + 0 = 1.50
:as_second
select tests.mark(:'b2', :'s1');
select tests.assert(tests.due(:'t2', '2025-02-01') = -45000, 'one present, two not: ' || tests.due(:'t2', '2025-02-01'));
select tests.mark(:'b2', :'s2');
select tests.assert(tests.due(:'t2', '2025-02-01') = 0, 'the second pupil was there');
select tests.mark(:'b2', :'s3', 'late');
select tests.assert(tests.due(:'t2', '2025-02-01') = 45000, 'and the third, late');
select tests.mark(:'b2', :'s3', 'late'), tests.mark(:'b2', :'s3', 'present');
select tests.assert(tests.due(:'t2', '2025-02-01') = 45000 and tests.n(:'c') = 5, 'late or present is the same to payroll');
select tests.mark(:'b1', :'s1', 'absent');
select tests.assert(tests.due(:'t2', '2025-02-01') = 0, 'a mark made in time, corrected late');
:as_owner
select tests.assert((select late_cause = 'corrected' and late_days = array['2025-01-09'::date] and amount = -45000 and reason like '%corrected after%' from pay_adjustments where member_id = :'t2' and late_month is not null and late_days = array['2025-01-09'::date]), 'and says so');
select tests.assert(tests.untouched(:'c'), 'January stands');

\echo '96c. taken back, moved, given to another teacher, several at once'
:as_admin
update lessons set status = 'scheduled' where id = :'a2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000, 'not held after all');
select tests.assert((select count(*) = 1 from pay_adjustments where late_cause = 'undone' and amount = -50000 and late_days = array['2025-01-31'::date]), 'with its reason');
select tests.mark(:'a2', :'s1');
select tests.assert(tests.due(:'t1', '2025-02-01') = 100000, 'held again');
update lessons set status = 'cancelled' where id in (:'a1', :'a2', :'a3');
select tests.assert(tests.due(:'t1', '2025-02-01') = -50000, 'three in one go, one of them paid in January: ' || tests.due(:'t1', '2025-02-01'));
update lessons set status = 'held' where id in (:'a1', :'a2', :'a3');
select tests.assert(tests.due(:'t1', '2025-02-01') = 100000, 'and back');
select tests.assert((select late_days = array['2025-01-08', '2025-01-20', '2025-01-31']::date[] and amount = 150000 from pay_adjustments where cardinality(late_days) = 3 and amount > 0), 'all three days named');
-- the second teacher held it: by the lessons' group they have no price per lesson, so only the first loses it
update lessons set mentor_id = :'t2' where id = :'a2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000 and tests.due(:'t2', '2025-02-01') = 0, 'another teacher''s lesson');
update lessons set mentor_id = :'t1' where id = :'a2';
-- a substitute with a rule of their own for that group gets it, with that rule's base
update lessons set mentor_id = :'t1' where id = :'b2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 100000 + 1000000 + 60000, 'a substitute by their own rule for the group, its base included: ' || tests.due(:'t1', '2025-02-01'));
update lessons set mentor_id = :'t2' where id = :'b2';
-- into the open month and back
update lessons set starts_at = starts_at + interval '20 days', ends_at = ends_at + interval '20 days' where id = :'a2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000, 'moved to February: off January');
update lessons set starts_at = starts_at - interval '20 days', ends_at = ends_at - interval '20 days' where id = :'a2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 100000, 'and back');
delete from lessons where id = :'a3';
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000, 'deleted, with its attendance');
update lessons set topic = 'Reading' where id = :'a2'; update lessons set status = 'held' where id = :'a2';
select tests.assert(tests.due(:'t1', '2025-02-01') = 50000 and tests.untouched(:'c'), 'other edits pay nothing');

\echo '96d. approved again: it is on that payslip, and later corrections go to the month after; a new teacher of the group is not touched'
:as_owner
select approve_payroll(:'c', '2025-02-01');
select tests.assert((select adjustments = 50000 and rule_amount = 80000 and amount = 130000 from payslips where member_id = :'t1' and month = '2025-02-01'), 'on February''s payslip: ' || (select adjustments || ' ' || rule_amount from payslips where member_id = :'t1' and month = '2025-02-01'));
select payroll_month(:'c', '2025-02-01') as pm \gset
select tests.assert((select bool_or(a ? 'late_month' and a->>'late_month' = '2025-01-01') from jsonb_array_elements(:'pm'::jsonb->'lines') l, jsonb_array_elements(l->'adjustment_list') a), 'and explained there for good');
:as_admin
select update_group(:'g2', 'Shares', :'t1', null, null);
select tests.mark(:'b1', :'s1', 'present');
select tests.assert(tests.due(:'t2', '2025-03-01') = 45000 and tests.due(:'t1', '2025-03-01') = 0, 'January was the old teacher''s');
select tests.assert(tests.due(:'t2', '2025-02-01') = 0 and tests.due(:'t1', '2025-02-01') = 50000 and tests.untouched(:'c'), 'nothing was added to an approved month');
select update_group(:'g2', 'Shares', :'t2', null, null);

\echo '96e. rights: nobody removes or invents one; who sees it; other centres; the audit log'
select id as adj from pay_adjustments where late_month is not null and month = '2025-03-01' \gset
select tests.expect_fail(format('select void_pay_adjustment(%L, ''not needed'')', :'adj'), 'can''t be removed');
:as_owner
select tests.expect_fail(format('select void_pay_adjustment(%L, ''not needed'')', :'adj'), 'can''t be removed');
select tests.expect_fail(format('insert into pay_adjustments (center_id, member_id, month, amount, reason) values (%L, %L, ''2025-03-01'', 5, ''xxx'')', :'c', :'t1'), 'permission denied');
select tests.expect_fail('select app.late_pay_of(null, null, null)', 'permission denied');
select tests.expect_fail('select * from payroll_groups', 'permission denied');
select tests.assert((select count(*) from audit_log where table_name = 'pay_adjustments' and action = 'insert' and new_data->>'late_month' is not null and actor_user_id is not null) = tests.n(:'c'), 'each one is in the audit log, with who caused it');
-- a bonus a person added is removed as before
select add_pay_adjustment(:'c', :'t1', '2025-03-01', 1000, 'by hand') as hand \gset
select void_pay_adjustment(:'hand', 'by mistake');
:as_mentor
select tests.expect_count(format('select 1 from pay_adjustments where member_id = %L', :'t2'), 0);
select tests.expect_fail(format('select tests.mark(%L, %L)', :'b1', :'s1'), 'forbidden');
:as_acad
select tests.expect_count('select 1 from pay_adjustments', 0);
:as_pupil
select tests.expect_count('select 1 from pay_adjustments', 0);
:as_other
select tests.expect_count(format('select 1 from pay_adjustments where center_id = %L', :'c'), 0);
select tests.expect_count(format('select 1 from audit_log where center_id = %L', :'c'), 0);
select tests.expect_fail(format('select tests.mark(%L, %L)', :'a1', :'s1'), 'forbidden');
:as_super
select tests.assert(not exists (select 1 from pay_adjustments a join groups g on g.id = a.late_group_id join memberships m on m.id = a.member_id where g.center_id <> a.center_id or m.center_id <> a.center_id), 'all within the centre');
-- the server's own key: no name on it, still made and explained
:as_server
update attendance_records set status = 'absent' where lesson_id = :'b1' and student_id = :'s1';
select tests.assert(tests.due(:'t2', '2025-03-01') = 0 and (select count(*) = 1 from pay_adjustments where created_by is null and late_cause = 'corrected'), 'a change by the server');
delete from attendance_records where lesson_id = :'b1' and student_id = :'s1';
select tests.assert(tests.due(:'t2', '2025-03-01') = 0, 'no mark is the same as absent');
insert into attendance_records (center_id, lesson_id, student_id, status) values (:'c', :'b1', :'s1', 'present');
select tests.assert(tests.due(:'t2', '2025-03-01') = 45000, 'and a new mark is not');
:as_super
-- a failed save leaves nothing behind
:as_second
select tests.expect_fail(format('select mark_attendance(%L, jsonb_build_array(jsonb_build_object(''student_id'', %L, ''status'', ''absent''), jsonb_build_object(''student_id'', gen_random_uuid(), ''status'', ''present'')))', :'b1', :'s1'), 'not in this group');
select tests.assert(tests.due(:'t2', '2025-03-01') = 45000, 'all or nothing');
-- turned off and on, payroll loses nothing
:as_owner
select set_payroll_enabled(:'c', false);
:as_admin
select tests.mark(:'b2', :'s1', 'absent');
:as_owner
select set_payroll_enabled(:'c', true);
select tests.assert(tests.due(:'t2', '2025-03-01') = 0, 'counted while payroll was hidden');

\echo '96f. three hundred random changes: the payslips and the adjustments always come to what was earned'
:as_super
select tests.lesson(g, m, d + h) from (values (:'g1'::uuid, :'t1'::uuid, interval '0'), (:'g2', :'t2', interval '2 hours')) x(g, m, h), unnest(array['2025-01-22 15:00', '2025-01-27 15:00', '2025-02-12 15:00', '2025-02-19 15:00']::timestamp[]) d;
select setseed(0.42);
do $$
declare v_c uuid := (select id from centers where slug = 'late'); v_l uuid; r float; v_bad text;
begin
  for i in 1..300 loop
    r := random();
    select id into v_l from lessons where center_id = v_c and starts_at < '2025-02-28' order by random() limit 1;
    if r < 0.6 then
      insert into attendance_records (center_id, lesson_id, student_id, status) select v_c, v_l, s.id, (array['present','absent','late','excused'])[1 + floor(random() * 4)]::attendance_status from students s where s.center_id = v_c and random() < 0.6
        on conflict (lesson_id, student_id) do update set status = excluded.status;
      update lessons set status = 'held' where id = v_l and status = 'scheduled';
    -- a clash of timetables is refused and undone, and must leave no trace here either
    elsif r < 0.75 then begin update lessons set status = (array['held','scheduled','cancelled'])[1 + floor(random() * 3)]::lesson_status where center_id = v_c and starts_at < '2025-02-28' and random() < 0.3; exception when exclusion_violation then null; end;
    elsif r < 0.85 then begin update lessons set mentor_id = (select id from tests.who where u in ('84', '85') order by random() limit 1) where id = v_l; exception when exclusion_violation then null; end;
    elsif r < 0.95 then delete from attendance_records where lesson_id = v_l and random() < 0.5;
    else begin update lessons set starts_at = starts_at + interval '7 days', ends_at = ends_at + interval '7 days' where id = v_l and starts_at < '2025-02-20'; exception when exclusion_violation or unique_violation then null; end; end if;
  end loop;
  -- earned by the rules of then = the rule part of the payslip + everything late, in every month it landed
  select string_agg(format('%s %s: earned %s, paid %s', m.month, w.u, c.rule_amount, coalesce(s.rule_amount, 0) + coalesce(a.sum, 0)), '; ') into v_bad
    from payroll_months m cross join tests.who w
    left join lateral (select rule_amount from app.payroll_compute(v_c, m.month) x where x.member_id = w.id) c on true
    left join payslips s on s.center_id = v_c and s.month = m.month and s.member_id = w.id
    left join lateral (select sum(amount) from pay_adjustments where member_id = w.id and late_month = m.month) a on true
   where m.center_id = v_c and w.role = 'mentor' and coalesce(c.rule_amount, 0) <> coalesce(s.rule_amount, 0) + coalesce(a.sum, 0);
  if v_bad is not null then raise exception 'does not add up: %', v_bad; end if;
end $$;
select tests.assert(tests.untouched(:'c') and tests.n(:'c') > 60 and not exists (select 1 from pay_adjustments where center_id = :'c' and late_month is not null and month in ('2025-01-01') ), 'and January still stands');
SQL

echo '96g. at the same time: one lesson saved twice, two pupils of one lesson, two lessons, a month being approved'
q <<'SQL' >/dev/null
create table tests.f as select c.id c, (select id from groups where center_id = c.id and name = 'Lessons') g1, (select id from groups where center_id = c.id and name = 'Shares') g2,
  (select id from tests.who where u = '84') t1, (select id from tests.who where u = '85') t2 from centers c where c.slug = 'late';
create table tests.l as select n, case when n in (1, 5) then tests.lesson(g1, t1, '2025-01-24 08:00'::timestamp + n * interval '1 hour') else tests.lesson(g2, t2, '2025-01-24 08:00'::timestamp + n * interval '1 hour') end id from tests.f, generate_series(1, 6) n;
create table tests.s as select row_number() over (order by full_name) n, id from students where center_id = (select c from tests.f);
create view tests.sums as select u, coalesce((select sum(amount) from pay_adjustments a where a.member_id = w.id and late_month = '2025-01-01'), 0)::bigint as late,
  (select rule_amount from app.payroll_compute((select c from tests.f), '2025-01-01') x where x.member_id = w.id) - (select rule_amount from payslips p where p.member_id = w.id and month = '2025-01-01') as owed from tests.who w where role = 'mentor';
SQL
right() { local x; x=$(q -c "select string_agg(u || ' owed ' || owed || ' has ' || late, '; ') from tests.sums where owed <> late"); [ -z "$x" ] || fail "$1: $x"; }
right "before"
late() { q -c "select late from tests.sums where u = '$1'"; }
# session <name> <who> <sql...> [hold]: marks as that person, waits before it commits
session() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" >"$OUT/$1" 2>&1 <<<"begin; select tests.login('$2'); $3; select pg_sleep(${4:-0}); commit;" || { cat "$OUT/$1"; return 1; }; }
# waits until the first session has done its work and holds its locks; a fixed pause is too short on a busy machine
holding() { q -c "do \$\$ begin for i in 1..1000 loop perform pg_stat_clear_snapshot(); if exists (select 1 from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and wait_event = 'PgSleep') then return; end if; perform pg_sleep(0.02); end loop; raise 'never held'; end \$\$" || fail "the first session never got there"; }
MARK() { echo "select tests.mark((select id from tests.l where n = $1), (select id from tests.s where n = $2), '${3:-present}')"; }
was=$(late 84)
session a 84 "$(MARK 1 1)" 1 & session b 82 "$(MARK 1 1)" & session c 84 "$(MARK 1 2)" & session d 82 "$(MARK 1 1)" & wait %1 %2 %3 %4 || fail "saving one lesson four times"
[ "$(late 84)" = $((was + 50000)) ] || fail "one lesson, four saves at once: $was -> $(late 84)"; right "one lesson, four saves"
session a 85 "$(MARK 2 1)" 2 & holding; session b 82 "$(MARK 2 2)" & session c 83 "$(MARK 2 3)" & wait || fail "two pupils"
right "pupils of one lesson by three people"
session a 85 "$(MARK 3 1)" 2 & holding; session b 82 "$(MARK 4 2)" & session c 83 "$(MARK 2 1 absent)" & wait || fail "two lessons"
right "different lessons of one group"
[ "$(q -c "select count(*) from attendance_records where lesson_id in (select id from tests.l)")" = 7 ] || fail "a mark was lost"
# March is approved while January is corrected: the adjustment is either in March's payslip or in April
session a 81 "select approve_payroll(c, '2025-03-01') from tests.f" 2 & holding; session b 82 "$(MARK 5 1)" & wait || fail "during an approval"
[ "$(q -c "select month from pay_adjustments where late_days = array['2025-01-24'::date] order by created_at desc, id limit 1")" = 2025-04-01 ] || fail "not in the month after the one being approved"
session a 82 "$(MARK 6 1)" 2 & holding; session b 81 "select approve_payroll(c, '2025-04-01') from tests.f" & wait || fail "before an approval"
q -c "select tests.assert(p.adjustments = (select coalesce(sum(amount), 0) from pay_adjustments a where a.member_id = p.member_id and a.month = p.month and voided_at is null), 'a payslip without its adjustment') from payslips p, tests.f where p.center_id = c" >/dev/null || fail "payslips"
right "around approvals"
q -c "select tests.assert(tests.untouched(c), 'January') from tests.f" >/dev/null || fail "January"

echo '96h. late-lessons.sql finds what 0096 did not pay; clearing a demo pays nothing; the way back keeps every sum'
q -c "alter table lessons disable trigger lessons_late_pay" -c "alter table attendance_records disable trigger attendance_late_pay" -c "select tests.login('82')" \
  -c "select tests.mark(tests.lesson(g1, t1, '2025-01-13 07:00'), (select id from tests.s where n = 1)) from tests.f" -c "alter table lessons enable trigger lessons_late_pay" -c "alter table attendance_records enable trigger attendance_late_pay" >/dev/null
q -f queries/late-lessons.sql > "$OUT/log"; [ "$(grep -c "2025-01-13|Lessons|84|per_lesson|50000" "$OUT/log")" = 1 ] && ! grep -q "2025-01-24" "$OUT/log" || { cat "$OUT/log"; fail "late-lessons.sql"; }
q >"$OUT/log" 2>&1 <<'SQL' || { cat "$OUT/log"; fail "clearing a demo"; }
begin;
select set_config('app.cleanup', 'on', true);
create temp table was as select count(*) n from pay_adjustments;
delete from lessons where center_id = (select c from tests.f);
select tests.assert((select n from was) = (select count(*) from pay_adjustments), 'clearing a demo pays nothing');
rollback;
SQL
sums() { q -c "select count(*), sum(amount), md5(string_agg(id::text || amount || reason || month, ',' order by id)) from pay_adjustments" -c "select count(*), sum(amount) from payslips" -c "select count(*) from attendance_records" -c "select count(*), sum(amount) from expenses"; }
teachers() { q -c "select md5(string_agg(month || group_id::text || coalesce(mentor_id::text, '-'), ',' order by month, group_id)) from payroll_groups where center_id = (select c from tests.f)"; }
q -c 'drop view tests.sums'; was=$(sums); led=$(teachers); q -1 -f $R >/dev/null || fail "the rollback does not run with late pay in place"; [ "$(sums)" = "$was" ] || fail "the rollback changed a sum"
[ "$(q -c "select count(*) from pay_adjustments where created_by is null")" = 0 ] || fail "a name is missing"
q -1 -f $M >/dev/null; [ "$(sums)" = "$was" ] || fail "0096 changed a sum"; [ "$(teachers)" = "$led" ] || fail "the payslips do not say who led the groups"
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "96a-96h. late lessons: paid once, corrected, taken back, rights, 300 random changes, several at once, the way back"
