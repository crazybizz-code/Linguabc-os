#!/usr/bin/env bash
# 0095: no payment in the future or in an approved payroll month (also while
# it is being approved), no attendance outside the time in the group, a
# password link for students without an email, and the rollback. Own copy of
# the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0095_crm_integrity.sql; R=rollback/0095_crm_integrity.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0095 behaviour"
\set QUIET on
\o /dev/null
\set as_owner   'reset role; select tests.login(''71''); set role authenticated;'
\set as_admin   'reset role; select tests.login(''72''); set role authenticated;'
\set as_acad    'reset role; select tests.login(''73''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''74''); set role authenticated;'
\set as_student 'reset role; select tests.login(''75''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_server  'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set as_service 'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role authenticated;'
\set as_super   'reset role; select tests.login('''');'
:as_super
delete from active_roles;
-- a centre of its own; 75 joined with a phone only, 76 with an email
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, e, jsonb_build_object('phone', p) from (values
  ('71', 'o@c.uz', null), ('72', 'a@c.uz', null), ('73', 'm@c.uz', null), ('74', 't@c.uz', null),
  ('75', 'p998770000005@phone.linguabc.xyz', '+998 77 000 00 05'), ('76', 's@c.uz', '+998770000006'), ('77', 'p998770000007@phone.linguabc.xyz', '+998770000007'),
  ('78', 'p998770000008@phone.linguabc.xyz', '+998770000008')) x(u, e, p);
insert into centers (name, slug) values ('Gamma', 'gamma') returning id as c \gset
select id as other from centers where slug = 'beta' \gset
create temp table who (u text, role member_role, id uuid);
insert into who select u, r::member_role, gen_random_uuid() from (values ('71', 'owner'), ('72', 'admin'), ('73', 'academic_manager'), ('74', 'mentor'), ('75', 'student'), ('76', 'student'), ('77', 'student'), ('78', 'parent')) x(u, r);
insert into memberships (id, center_id, user_id, role, status, full_name) select id, :'c', ('00000000-0000-0000-0000-0000000000' || u)::uuid, role, 'active', u from who;
select id as mt from who where u = '74' \gset
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code, default_monthly_fee) values (:'c', 'K', 'K', 400000) returning id as k \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, start_date) values (:'c', :'b', :'k', :'mt', 'G', '2026-01-01') returning id as g \gset
create temp table st (u text, id uuid);
insert into st values ('75', gen_random_uuid()), ('76', gen_random_uuid()), ('77', gen_random_uuid()), ('none', gen_random_uuid());
insert into students (id, center_id, full_name, membership_id) select st.id, :'c', st.u, w.id from st left join who w on w.u = st.u;
select id as s5 from st where u = '75' \gset
select id as s6 from st where u = '76' \gset
select id as s7 from st where u = '77' \gset
select id as s0 from st where u = 'none' \gset
insert into guardians (center_id, student_id, full_name, membership_id, is_primary) select :'c', :'s5', 'Mother', id, true from who where u = '78';
-- the last three months, in Tashkent
select date_trunc('month', now() at time zone 'Asia/Tashkent')::date as m0, (date_trunc('month', now() at time zone 'Asia/Tashkent') - interval '1 month')::date as m1, (date_trunc('month', now() at time zone 'Asia/Tashkent') - interval '2 months')::date as m2 \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, start_date) values (:'c', :'s5', :'g', 400000, :'m2') returning id as e5 \gset
insert into invoices (center_id, student_id, enrollment_id, period, amount, due_date) values (:'c', :'s5', :'e5', :'m1', 400000, :'m1'), (:'c', :'s5', :'e5', :'m0', 400000, :'m0');
select id as i1 from invoices where enrollment_id = :'e5' and period = :'m1' \gset
select id as i0 from invoices where enrollment_id = :'e5' and period = :'m0' \gset
:as_owner
select set_payroll_enabled(:'c', true);
select set_pay_rule(:'c', :'mt', 'fee_share', :'m2', p_percent => 50);

\echo '95a. payments dated in the future are refused, whoever asks; now and earlier are fine'
create function pg_temp.pay(i uuid, a bigint, at timestamptz) returns text language sql as $$ select receipt_no from record_payment(i, a, 'cash', null, null, at) $$;
:as_admin
select tests.expect_fail(format('select pg_temp.pay(%L, 1000, now() + interval ''40 days'')', :'i0'), 'dated in the future');
select tests.expect_fail(format('select pg_temp.pay(%L, 1000, now() + interval ''1 minute'')', :'i0'), 'dated in the future');
:as_service
select tests.expect_fail(format('select pg_temp.pay(%L, 1000, now() + interval ''1 hour'')', :'i0'), 'dated in the future');
:as_server
select tests.expect_fail(format('insert into payments (center_id, student_id, invoice_id, amount, method, receipt_no, paid_at) values (%L, %L, %L, 1, ''cash'', ''X'', now() + interval ''1 day'')', :'c', :'s5', :'i0'), 'dated in the future');
:as_admin
select tests.assert((select receipt_no from record_payment(:'i0', 1000, 'cash')) is not null, 'a payment now');
select tests.assert(pg_temp.pay(:'i1', 100000, :'m1'::date + time '12:00' at time zone 'Asia/Tashkent') is not null, 'late money in a month still open');
select tests.expect_count(format('select 1 from payments where center_id = %L', :'c'), 2);

\echo '95b. an approved month stays as it was paid; late money counts in the next payroll'
:as_owner
select approve_payroll(:'c', :'m1');
create function pg_temp.slip(c uuid, m date) returns text language sql as $$ select fee_base || ' ' || amount from payslips where center_id = c and month = m and full_name = '74' $$;
select tests.assert(pg_temp.slip(:'c', :'m1') = '100000 50000', 'half of 100,000: ' || pg_temp.slip(:'c', :'m1'));
:as_admin
select tests.expect_fail(format('select pg_temp.pay(%L, 200000, %L)', :'i1', :'m1'::date + time '12:00' at time zone 'Asia/Tashkent'), 'already approved.*today''s date.*next payroll');
-- the month begins and ends at midnight in Tashkent, 19:00 in UTC
select tests.expect_fail(format('select pg_temp.pay(%L, 200000, %L)', :'i1', :'m1'::date::timestamp at time zone 'Asia/Tashkent'), 'already approved');
select tests.expect_fail(format('select pg_temp.pay(%L, 200000, %L)', :'i1', (:'m0'::date::timestamp - interval '1 second') at time zone 'Asia/Tashkent'), 'already approved');
select tests.assert(pg_temp.pay(:'i1', 1, (:'m1'::date::timestamp - interval '1 second') at time zone 'Asia/Tashkent') is not null, 'the second before belongs to the month before');
select tests.assert(pg_temp.pay(:'i1', 1, :'m0'::date::timestamp at time zone 'Asia/Tashkent') is not null, 'and the first of this month is open');
:as_service
select tests.expect_fail(format('select pg_temp.pay(%L, 200000, %L)', :'i1', :'m1'::date + time '12:00' at time zone 'Asia/Tashkent'), 'already approved');
:as_admin
select tests.assert((select receipt_no from record_payment(:'i1', 200000, 'cash', 'paid late')) is not null, 'the same money, dated today, settles last month''s invoice');
:as_owner
select tests.assert(pg_temp.slip(:'c', :'m1') = '100000 50000', 'the payslip did not move');
:as_super
select tests.assert((select fee_base = 201001 and rule_amount = 100501 from app.payroll_compute(:'c', :'m0') where full_name = '74'), 'the teacher gets the share this month: ' || (select fee_base || ' ' || rule_amount from app.payroll_compute(:'c', :'m0') where full_name = '74'));
select id as p1 from payments where invoice_id = :'i1' and amount = 100000 \gset
:as_owner
select tests.assert((select receipt_no from refund_payment(:'p1', 40000, 'asked back')) like 'RF-%', 'a refund of last month''s money is this month''s');
:as_super
select tests.assert((select fee_base = 161001 from app.payroll_compute(:'c', :'m0') where full_name = '74') and pg_temp.slip(:'c', :'m1') = '100000 50000', 'taken off this month, not the approved one');
-- another centre's approval is nobody else's business
select id as oi, center_id as oc from invoice_balances b where b.center_id not in (:'c') and b.payment_status <> 'void' and b.amount - b.paid - b.credited > 1
   and not exists (select 1 from payroll_months p where p.center_id = b.center_id and p.month = :'m1') limit 1 \gset
:as_service
select tests.assert(pg_temp.pay(:'oi', 1, :'m1'::date + time '12:00' at time zone 'Asia/Tashkent') is not null, 'the other centre''s month is open');

\echo '95c. attendance: first and last day count, in Tashkent; a new time in the group is a new enrolment'
:as_super
create function pg_temp.lesson(c uuid, g uuid, m uuid, at timestamp) returns uuid language sql as $$ insert into lessons (center_id, group_id, mentor_id, starts_at, ends_at) values (c, g, m, at at time zone 'Asia/Tashkent', (at + interval '1 hour') at time zone 'Asia/Tashkent') returning id $$;
insert into enrollments (center_id, student_id, group_id, monthly_fee, start_date) values (:'c', :'s6', :'g', 400000, :'m1'::date + 4) returning id as e6 \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 3 + time '10:00') as before \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 4 + time '03:00') as firstday \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 9 + time '10:00') as mid \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 14 + time '23:00') as lastday \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 15 + time '03:00') as after \gset
select pg_temp.lesson(:'c', :'g', :'mt', :'m1'::date + 24 + time '10:00') as back \gset
create function pg_temp.mark(l uuid, s uuid, v text default 'present') returns int language sql as $$ select mark_attendance(l, jsonb_build_array(jsonb_build_object('student_id', s, 'status', v))) $$;
:as_mentor
select tests.expect_fail(format('select pg_temp.mark(%L, %L)', :'before', :'s6'), 'not in this group');
select tests.assert(pg_temp.mark(:'firstday', :'s6') = 1, '3 in the morning of the first day, still the day before in UTC');
select tests.assert(pg_temp.mark(:'mid', :'s6') = 1 and pg_temp.mark(:'after', :'s6') = 1, 'marked while in the group');
:as_admin
select end_enrollment(:'e6', :'m1'::date + 14, 'price');
select tests.assert(pg_temp.mark(:'lastday', :'s6') = 1, 'the last day, marked after leaving');
select tests.assert(pg_temp.mark(:'mid', :'s6', 'late') = 1, 'an old mark can still be corrected');
select tests.expect_fail(format('select pg_temp.mark(%L, %L, ''late'')', :'after', :'s6'), 'not in this group');
select tests.expect_fail(format('select pg_temp.mark(%L, %L)', :'back', :'s6'), 'not in this group');
select tests.expect_fail(format('select mark_attendance(%L, ''[{"student_id":"%s","status":"present"},{"student_id":"%s","status":"present"}]'')', :'back', :'s5', :'s6'), 'not in this group');
select tests.expect_count(format('select 1 from attendance_records where lesson_id = %L', :'back'), 0);
select tests.expect_fail(format('select pg_temp.mark(%L, %L)', :'mid', :'s0'), 'not in this group');
:as_server
select tests.expect_fail(format('insert into attendance_records (center_id, lesson_id, student_id, status) values (%L, %L, %L, ''present'')', :'c', :'back', :'s6'), 'not in this group');
:as_admin
select tests.assert((select status = 'present' from attendance_records where lesson_id = :'after' and student_id = :'s6'), 'the mark from before the back-dated leave is history and stays');
select enroll_student(:'s6', :'g', p_start_date => :'m1'::date + 20);
select tests.assert(pg_temp.mark(:'back', :'s6') = 1, 'came back');
select tests.expect_fail(format('select pg_temp.mark(%L, %L)', :'after', :'s6'), 'not in this group');
:as_acad
select tests.assert(pg_temp.mark(:'mid', :'s5') = 1, 'the academic manager marks as before');
:as_other
select tests.expect_fail(format('select pg_temp.mark(%L, %L)', :'mid', :'s5'), 'forbidden');

\echo '95d. a password link: who may ask, for whom'
reset role;
-- from 0097 only the server sees the code, and only for a student with Telegram connected (49f)
insert into recovery_channels (user_id, telegram_user_id, connected_at) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, u::bigint, now() from unnest(array['75', '77']) u;
create function tests.server_code(p_reset uuid) returns text language plpgsql security definer as $$
declare was text := current_setting('request.jwt.claims', true); v text; begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', false); select code into v from public.send_password_reset(p_reset);
  perform set_config('request.jwt.claims', was, false); return v; end $$;
grant execute on function tests.server_code(uuid) to public;
create function pg_temp.link(s uuid, how text default 'in_person') returns text language sql as $$ select tests.server_code(reset_id) from start_password_reset(s, how) $$;
:as_other
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'forbidden');
:as_acad
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'forbidden');
:as_mentor
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'forbidden');
:as_student
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'forbidden');
:as_anon
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'permission denied');
:as_admin
select tests.expect_fail('select pg_temp.link(gen_random_uuid())', 'forbidden');
select tests.expect_fail(format('select pg_temp.link(%L, null)', :'s5'), 'made sure');
select tests.expect_fail(format('select pg_temp.link(%L, ''trust me'')', :'s5'), 'made sure');
select tests.expect_fail(format('select pg_temp.link(%L)', :'s0'), 'no working login');
select tests.expect_fail(format('select pg_temp.link(%L)', :'s6'), 'signed up with an email');
select tests.expect_fail('select claim_password_reset(''x'', ''y'')', 'permission denied');
select tests.expect_fail('select finish_password_reset(gen_random_uuid(), true)', 'permission denied');
select tests.expect_fail('select * from password_resets', 'permission denied');
:as_super
-- a login that opens anything more than this one student is not the centre's to reset
create function pg_temp.more(what text) returns void language plpgsql as $$ begin
  perform tests.login('72'); set local role authenticated;
  perform tests.expect_fail(format('select pg_temp.link(%L)', (select id from students where full_name = '77')), 'more than being a student'); raise notice '%', what; reset role; perform tests.login(''); end $$;
set client_min_messages = warning;
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000077', 'mentor', 'active', 'x') returning id as x \gset
select pg_temp.more('a teacher here'); update memberships set status = 'suspended' where id = :'x'; select pg_temp.more('a former teacher'); delete from memberships where id = :'x';
insert into memberships (center_id, user_id, role, status, full_name) values (:'other', '00000000-0000-0000-0000-000000000077', 'student', 'active', 'x') returning id as x \gset
select pg_temp.more('a student in another centre'); delete from memberships where id = :'x';
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000077'); select pg_temp.more('a Jamy admin'); delete from platform_admins where user_id::text like '%77';

\echo '95e. using it: once, with the right phone number, for 15 minutes'
:as_admin
select pg_temp.link(:'s5', 'called_number') as c1 \gset
:as_super
select tests.assert(:'c1' ~ '^[0-9A-F]{32}$' and (select expires_at between now() + interval '14 minutes' and now() + interval '16 minutes' from password_resets), 'a link for 15 minutes');
select tests.assert((select r::text not like '%' || :'c1' || '%' and r.checked_by = 'called_number' and r.issued_by = w.id from password_resets r, who w where w.u = '72'), 'only the hash is kept, with who and how');
:as_server
create function pg_temp.claim(p_code text, p_phone text) returns text language sql as $$ select coalesce((select right(user_id::text, 2) from claim_password_reset(p_code, p_phone)), '-') $$;
select tests.assert(pg_temp.claim('0000000000000000', '+998770000005') = '-' and pg_temp.claim(null, null) = '-', 'a made-up code');
select tests.assert(pg_temp.claim(:'c1', '+998770000006') = '-' and pg_temp.claim(:'c1', '') = '-', 'another phone number');
select tests.assert(pg_temp.claim(lower(:'c1'), '998 77 000-00-05') = '75', 'however the number is written');
select tests.assert(pg_temp.claim(:'c1', '+998770000005') = '-', 'not twice at the same time');
:as_super
select id as r1 from password_resets where claimed_at is not null \gset
:as_server
select finish_password_reset(:'r1', false);
select tests.assert(pg_temp.claim(:'c1', '+998770000005') = '75', 'Supabase refused the password: the link works again');
select finish_password_reset(:'r1', true);
select tests.assert(pg_temp.claim(:'c1', '+998770000005') = '-', 'spent');
select tests.expect_fail(format('select finish_password_reset(%L, true)', :'r1'), 'not being used');
:as_super
select tests.assert((select string_agg(action, ' ' order by id) from audit_log where table_name = 'password_resets' and row_id = :'r1') = 'issue send wrong_phone wrong_phone claim release claim use', 'every step is in the audit log: ' || (select string_agg(action, ' ' order by id) from audit_log where row_id = :'r1'));
select tests.assert((select actor_user_id::text like '%72' and center_id = :'c' and new_data->>'checked_by' = 'called_number' from audit_log where row_id = :'r1' and action = 'issue'), 'and who asked for it');
select tests.assert(not exists (select 1 from audit_log where table_name = 'password_resets' and (new_data::text ~ 'hash' or new_data::text like '%' || :'c1' || '%')), 'never the code or its hash');
select tests.assert((select string_agg(w.u, ' ' order by w.u) from notifications n join who w on w.id = n.recipient_id where n.data->>'kind' = 'password_reset') = '75 78', 'the student and the parent are told');
:as_owner
select tests.assert((select count(*) from audit_log where table_name = 'password_resets') = 8, 'the owner reads the log');
:as_other
select tests.expect_count('select 1 from audit_log where table_name = ''password_resets''', 0);

\echo '95f. what ends a link early'
:as_owner
select pg_temp.link(:'s5') as c2 \gset
select pg_temp.link(:'s5') as c3 \gset
:as_server
select tests.assert(pg_temp.claim(:'c2', '+998770000005') = '-', 'a new link cancels the last one');
select pg_temp.claim(:'c3', '+998770000009') from generate_series(1, 5);
select tests.assert(pg_temp.claim(:'c3', '+998770000005') = '-', 'five wrong phone numbers');
:as_admin
select pg_temp.link(:'s5') as c4 \gset
:as_super
update password_resets set expires_at = now() - interval '1 second' where used_at is null and cancelled_at is null;
:as_server
select tests.assert(pg_temp.claim(:'c4', '+998770000005') = '-', 'after its time');
:as_admin
select pg_temp.link(:'s5') as c5 \gset
select tests.expect_fail(format('select pg_temp.link(%L)', :'s5'), 'Too many');
:as_super
update memberships set status = 'suspended' where id = (select id from who where u = '75');
:as_server
select tests.assert(pg_temp.claim(:'c5', '+998770000005') = '-', 'the student was suspended meanwhile');
:as_super
update memberships set status = 'active' where id = (select id from who where u = '75');
update memberships set status = 'suspended' where id = (select id from who where u = '72');
:as_server
select tests.assert(pg_temp.claim(:'c5', '+998770000005') = '-', 'or the administrator who made the link');
:as_super
update memberships set status = 'active' where id = (select id from who where u = '72');
insert into memberships (center_id, user_id, role, status, full_name) values (:'other', '00000000-0000-0000-0000-000000000075', 'mentor', 'active', 'x') returning id as x \gset
:as_server
select tests.assert(pg_temp.claim(:'c5', '+998770000005') = '-', 'or the student took a job somewhere');
:as_super
delete from memberships where id = :'x';
:as_server
select tests.assert(pg_temp.claim(:'c5', '+998770000005') = '75', 'otherwise it works');
:as_super
-- fifty a day for a centre
insert into password_resets (center_id, membership_id, user_id, code_hash, checked_by, issued_by, expires_at, cancelled_at)
  select :'c', a.id, '00000000-0000-0000-0000-000000000076', n::text, 'parent', b.id, now(), now() from who a, who b, generate_series(1, 44) n where a.u = '76' and b.u = '71';
:as_admin
select tests.assert(pg_temp.link(:'s7') is not null, 'the fiftieth');
select tests.expect_fail(format('select pg_temp.link(%L)', :'s7'), 'Too many');
SQL

echo '95g. a payment while the month is being approved: it waits, then it is refused; a payment in progress is waited for'
q -c "create table tests.f as select c.id c, i.id i, i.student_id s, (date_trunc('month', now() at time zone 'Asia/Tashkent') - interval '1 month')::date m from centers c join invoices i on i.center_id = c.id where c.slug = 'gamma' and i.period < date_trunc('month', now() at time zone 'Asia/Tashkent')::date limit 1" \
  -c "alter table payroll_months disable trigger all" -c "alter table payslips disable trigger all" -c "delete from payslips where center_id = (select c from tests.f)" -c "delete from payroll_groups where center_id = (select c from tests.f)" -c "delete from payroll_months where center_id = (select c from tests.f)" -c "alter table payroll_months enable trigger all" -c "alter table payslips enable trigger all"
PAY="insert into payments (center_id, student_id, invoice_id, amount, method, receipt_no, paid_at) select c, s, i, 7000, 'cash', 'RACE-' || :n, (m + 9)::timestamp at time zone 'Asia/Tashkent' from tests.f"
APPROVE="select tests.login('71'); select approve_payroll(c, m) from tests.f"
psql -X -q -v ON_ERROR_STOP=1 -v n=1 -d "$DB" >"$OUT/1" 2>&1 <<<"begin; $PAY; select pg_sleep(1.5); commit;" & sleep 0.5
q -c "$APPROVE" >"$OUT/2" 2>&1 || { cat "$OUT/2"; fail "approve"; }; wait
[ "$(q -c "select fee_base from payslips p, tests.f where p.center_id = c and month = m and full_name = '74'")" = 107000 ] || fail "the approval did not wait for the payment"
q -c "alter table payroll_months disable trigger all" -c "alter table payslips disable trigger all" -c "delete from payslips where center_id = (select c from tests.f)" -c "delete from payroll_groups where center_id = (select c from tests.f)" -c "delete from payroll_months where center_id = (select c from tests.f)" -c "alter table payroll_months enable trigger all" -c "alter table payslips enable trigger all"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" >"$OUT/1" 2>&1 <<<"begin; $APPROVE; select pg_sleep(1.5); commit;" & sleep 0.5
if psql -X -q -v ON_ERROR_STOP=1 -v n=2 -d "$DB" >"$OUT/2" 2>&1 <<<"$PAY;"; then fail "a payment slipped into a month being approved"; fi; wait
grep -q "already approved" "$OUT/2" || { cat "$OUT/1" "$OUT/2"; fail "another reason"; }
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f queries/crm-integrity.sql > "$OUT/log" 2>&1 || { cat "$OUT/log"; fail "crm-integrity.sql"; }

echo '95h. the way back: no row lost, exactly the schema before, and forward again'
rows() { q -c "select (select count(*) from payments), (select count(*) from attendance_records), (select count(*) from payslips), (select count(*) from audit_log)"; }
was=$(rows); q -1 -f $R >/dev/null; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
q -1 -f $M; [ "$(rows)" = "$was" ] || fail "0095 changed rows"
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "95a-95h. payment dates, approved payroll, attendance days, password links, two at once, the way back"
