-- A year of work for :centres centres of 200 students each. Set-based and
-- with triggers off, so it takes a minute or two; ids are md5 of a readable
-- name, so the pgbench scripts can compute them.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
set session_replication_role = replica;
set synchronous_commit = off;
set maintenance_work_mem = '512MB';
create schema load;
create function load.id(text) returns uuid language sql immutable parallel safe as $$ select md5($1)::uuid $$;
create table load.c as select c, load.id('centre' || c) id from generate_series(1, :centres) c;
create table load.g as   -- 20 groups each, 10 mentors, 2 groups per mentor
  select c.c, c.id center_id, g, load.id('group' || c.c || '-' || g) id, load.id('member-mentor' || c.c || '-' || (g % 10)) mentor_id, 4 + (g / 10) * 2 as hour
  from load.c, generate_series(0, 19) g;
create table load.s as   -- 200 students, 10 to a group
  select c.c, c.id center_id, s, s % 20 g, load.id('student' || c.c || '-' || s) id, load.id('group' || c.c || '-' || (s % 20)) group_id,
         load.id('enrol' || c.c || '-' || s) enrol_id
  from load.c, generate_series(0, 199) s;

insert into centers (id, name, slug, coins_enabled) select id, 'Centre ' || c, 'load-' || c, true from load.c;
insert into branches (id, center_id, name) select load.id('branch' || c), id, 'Main' from load.c;
insert into courses (id, center_id, name, code, default_monthly_fee) select load.id('course' || c), id, 'IELTS', 'IE', 600000 from load.c;
insert into rooms (id, center_id, branch_id, name) select load.id('room' || c || '-' || r), id, load.id('branch' || c), 'Room ' || r from load.c, generate_series(0, 9) r;

create table load.m as   -- everyone with a login
  select 'owner' kind, c, 0 n, id center_id, 'owner'::member_role role from load.c
  union all select 'admin', c, 0, id, 'admin' from load.c
  union all select 'academic', c, 0, id, 'academic_manager' from load.c
  union all select 'mentor', c, n, id, 'mentor' from load.c, generate_series(0, 9) n
  union all select 'student', c, s, center_id, 'student' from load.s
  union all select 'parent', c, s, center_id, 'parent' from load.s;
insert into auth.users (id, email) select load.id('user-' || kind || c || '-' || n), kind || c || '-' || n || '@load.test' from load.m;
insert into profiles (id, full_name) select load.id('user-' || kind || c || '-' || n), initcap(kind) || ' ' || c || '-' || n from load.m;
insert into memberships (id, center_id, user_id, role, status, full_name, created_at)
  select load.id('member-' || kind || c || '-' || n), center_id, load.id('user-' || kind || c || '-' || n), role, 'active', initcap(kind) || ' ' || c || '-' || n, now() - interval '1 year' from load.m;

insert into groups (id, center_id, branch_id, course_id, mentor_id, room_id, name, capacity, start_date)
  select id, center_id, load.id('branch' || c), load.id('course' || c), mentor_id, load.id('room' || c || '-' || (g % 10)), 'Group ' || g, 12, current_date - 365 from load.g;
insert into group_schedule_slots (center_id, group_id, weekday, start_time, end_time, room_id)
  select center_id, id, d, make_time(hour + 5, 0, 0), make_time(hour + 6, 30, 0), load.id('room' || c || '-' || (g % 10)) from load.g, unnest(array[1, 3, 5]) d;
insert into students (id, center_id, branch_id, membership_id, full_name, phone, joined_on)
  select id, center_id, load.id('branch' || c), load.id('member-student' || c || '-' || s), 'Student ' || lpad(s::text, 3, '0') || ' of ' || c, '+9989' || lpad((c * 1000 + s)::text, 8, '0'), current_date - 365 from load.s;
insert into guardians (center_id, student_id, membership_id, full_name, phone, relationship, is_primary)
  select center_id, id, load.id('member-parent' || c || '-' || s), 'Parent ' || s, '+9989' || lpad((c * 1000 + s)::text, 8, '1'), 'mother', true from load.s;
insert into enrollments (id, center_id, student_id, group_id, start_date, monthly_fee, due_day) select enrol_id, center_id, id, group_id, current_date - 365, 600000, 5 from load.s;

-- Monday, Wednesday, Friday for a year, two weeks ahead, and one just now for every group
insert into lessons (id, center_id, group_id, mentor_id, room_id, starts_at, ends_at, status)
  select load.id('lesson' || g.c || '-' || g.g || '-' || d::date), g.center_id, g.id, g.mentor_id, load.id('room' || g.c || '-' || (g.g % 10)),
         d + make_interval(hours => g.hour), d + make_interval(hours => g.hour + 1, mins => 30), (case when d < current_date then 'held' else 'scheduled' end)::lesson_status
  from load.g g, generate_series(current_date - 364, current_date + 14, interval '1 day') d where extract(isodow from d) in (1, 3, 5) and d::date <> current_date;
insert into lessons (id, center_id, group_id, mentor_id, starts_at, ends_at)
  select load.id('today' || c || '-' || g), center_id, id, mentor_id, now() - interval '4 hours' + make_interval(hours => (g / 10) * 2), now() - interval '3 hours' + make_interval(hours => (g / 10) * 2) from load.g;
insert into attendance_records (center_id, lesson_id, student_id, status, marked_by, marked_at)
  select l.center_id, l.id, s.id, (case when hashtext(l.id::text || s.id) % 20 = 0 then 'absent' when hashtext(l.id::text || s.id) % 17 = 0 then 'late' else 'present' end)::attendance_status, l.mentor_id, l.ends_at
  from lessons l join load.s s on s.group_id = l.group_id where l.status = 'held';

insert into invoices (id, center_id, student_id, enrollment_id, period, amount, due_date)
  select load.id('invoice' || s.c || '-' || s.s || '-' || k), s.center_id, s.id, s.enrol_id, p, 600000, p + 4
  from load.s s, generate_series(0, 11) k, lateral (select (date_trunc('month', current_date) - make_interval(months => k))::date p) x;
insert into payments (id, center_id, student_id, invoice_id, amount, method, receipt_no, received_by, paid_at)   -- 95% of older months, half of this one
  select load.id('payment' || i.id), i.center_id, i.student_id, i.id, 600000, 'cash', 'R-' || lpad(row_number() over (partition by i.center_id order by i.id)::text, 6, '0'),
         load.id('member-admin' || c.c || '-0'), least(i.period + interval '6 days', now())
  from invoices i join load.c c on c.id = i.center_id where abs(hashtext(i.id::text)) % 100 < case when i.period = date_trunc('month', current_date)::date then 50 else 95 end;
update centers set receipt_seq = 100000 where id in (select id from load.c);
insert into expenses (center_id, spent_on, category, amount, description, created_by)
  select id, current_date - k * 7, 'rent', 2000000, 'Rent', load.id('member-owner' || c || '-0') from load.c, generate_series(0, 51) k;

-- one homework a week for every group, 10 questions, each student's answers
insert into assignments (id, center_id, title, skill, source, status, created_by, approved_by, content)
  select load.id('assignment' || c || '-' || k), id, 'Reading ' || k, 'reading', 'upload', 'approved', load.id('member-academic' || c || '-0'), load.id('member-academic' || c || '-0'),
         jsonb_build_object('passage', repeat('A short passage about cities and water. ', 40), 'questions',
           (select jsonb_agg(jsonb_build_object('id', 'q' || q, 'type', 'short', 'prompt', 'Question ' || q)) from generate_series(1, 10) q))
  from load.c, generate_series(0, 51) k;
insert into assignment_keys (assignment_id, center_id, answers)
  select load.id('assignment' || c || '-' || k), id, (select jsonb_object_agg('q' || q, 'answer') from generate_series(1, 10) q) from load.c, generate_series(0, 51) k;
insert into homework (id, center_id, assignment_id, group_id, assigned_by, assigned_at, due_at)
  select load.id('homework' || g.c || '-' || g.g || '-' || k), g.center_id, load.id('assignment' || g.c || '-' || k), g.id, g.mentor_id, now() - make_interval(days => k * 7 + 5), now() - make_interval(days => k * 7 - 2)
  from load.g g, generate_series(0, 51) k;
insert into submissions (id, center_id, homework_id, student_id, status, answers, started_at, submitted_at, score)
  select load.id('submission' || s.c || '-' || s.s || '-' || k), s.center_id, load.id('homework' || s.c || '-' || s.g || '-' || k), s.id,
         (case when k = 0 then 'not_started' when k = 1 then 'submitted' else 'reviewed' end)::submission_status,
         case when k = 0 then '{}' else (select jsonb_object_agg('q' || q, 'answer ' || q) from generate_series(1, 10) q) end,
         case when k > 0 then now() - make_interval(days => k * 7) end, case when k > 0 then now() - make_interval(days => k * 7) end, case when k > 0 then 40 + (s.s + k) % 60 end
  from load.s s, generate_series(0, 51) k;

insert into mock_sessions (id, center_id, group_id, name, scheduled_at, examiner_id, status)
  select load.id('mock' || g.c || '-' || g.g || '-' || k), g.center_id, g.id, 'Mock ' || k, now() - make_interval(days => k * 90 + 10), g.mentor_id, 'completed' from load.g g, generate_series(0, 3) k;
insert into mock_results (center_id, mock_session_id, student_id, status, reading_band, listening_band, writing_band, speaking_band, released_at, updated_at)
  select s.center_id, load.id('mock' || s.c || '-' || s.g || '-' || k), s.id, 'completed', 6 + (s.s % 5) * 0.5, 6, 5.5, 6, now() - make_interval(days => k * 90), now() - make_interval(days => k * 90) from load.s s, generate_series(0, 3) k;

insert into activities (center_id, student_id, type, title, detail, occurred_at, ref_id)
  select center_id, student_id, 'homework'::activity_type, 'Homework submitted', 'Reading', submitted_at, homework_id from submissions where submitted_at is not null and center_id in (select id from load.c)
  union all select center_id, student_id, 'payment', 'Payment received', '600000 UZS', paid_at, id from payments where center_id in (select id from load.c)
  union all select center_id, student_id, 'attendance', 'Attendance: ' || status, null, marked_at, lesson_id from attendance_records where status <> 'present' and center_id in (select id from load.c);
insert into notifications (center_id, recipient_id, title, body, data, created_at, read_at)
  select s.center_id, load.id('member-' || w || s.c || '-' || s.s), 'New homework', 'Reading ' || k, jsonb_build_object('kind', 'homework', 'student_id', s.id), now() - make_interval(days => k * 7), case when k > 1 then now() end
  from load.s s, generate_series(0, 51) k, unnest(array['student', 'parent']) w;
insert into coin_ledger (center_id, student_id, amount, kind, ref_id, created_at)
  select center_id, student_id, 5, 'homework_on_time', homework_id, submitted_at from submissions where submitted_at is not null and center_id in (select id from load.c);
insert into audit_log (center_id, table_name, row_id, action, at)
  select center_id, 'payments', id, 'INSERT', paid_at from payments where center_id in (select id from load.c);
insert into leads (center_id, full_name, phone, source, stage, created_at)
  select id, 'Lead ' || k, '+99890' || lpad((c * 1000 + k)::text, 7, '0'), 'instagram', (enum_range(null::lead_stage))[1 + k % 4], now() - make_interval(days => k) from load.c, generate_series(0, 199) k;

-- half the parents use the bot; every group's last homework is waiting to be sent
insert into telegram_links (id, center_id, membership_id, telegram_user_id, chat_id)
  select load.id('link' || c || '-' || s), center_id, load.id('member-parent' || c || '-' || s), 1000000 + c * 1000 + s, 1000000 + c * 1000 + s from load.s where s % 2 = 0;
insert into telegram_outbox (center_id, notification_id, link_id, status, sent_at)
  select n.center_id, n.id, l.id, case when n.created_at > now() - interval '1 day' then 'queued' else 'sent' end, case when n.created_at <= now() - interval '1 day' then now() end
  from notifications n join telegram_links l on l.membership_id = n.recipient_id where n.center_id in (select id from load.c);

drop table load.m, load.g, load.s, load.c;
grant usage on schema load to authenticated, service_role;
