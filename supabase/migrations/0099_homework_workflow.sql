-- 0099: a mentor's daily work with homework (docs/HOMEWORK-P0.md, batch 2)
--
--  1. Homework for a whole group or for chosen students of it
--     (homework.audience). Everything that counts homework asks
--     app.homework_expected, so nobody "misses" work that was not theirs.
--  2. Changing the deadline and the note; withdrawing homework. Withdrawn work
--     is no longer asked of anyone, but what was handed in keeps its answers,
--     score and history, and its student still sees it.
--  3. Returning work for correction. The submission opens again and the
--     attempt goes to submission_attempts as it was: answers, score, band,
--     feedback, who marked it and when. AI results and releases stay in their
--     own history; the ones made before the return never count for the new
--     answers.
--  4. Drafts of assignments (assignment_drafts), editing and archiving.
--     Editing is possible until a student has started; after that a copy.
--     assignments.revision stops answers to an older version of the questions.
--
-- DEPLOY ORDER: after 0098, before the app of the same branch. The older app
-- keeps working: every function it calls still takes the same arguments.

create function app.p11_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> p_times then raise exception '0099: expected "%" % times in %, found %', p_old, p_times, p_fn, v_n; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ------------------------------------------------------------------ 1. who it is for
alter table public.homework
  add column audience text not null default 'group' check (audience in ('group', 'students')),
  add column withdrawn_at timestamptz,
  add column withdrawn_by uuid,
  add column withdrawn_reason text check (length(withdrawn_reason) <= 500),
  add foreign key (withdrawn_by, center_id) references public.memberships (id, center_id),
  add check ((withdrawn_at is null) = (withdrawn_by is null));
create index homework_withdrawn_by_fkx on public.homework (withdrawn_by, center_id) where withdrawn_by is not null;
create trigger homework_audit after update or delete on public.homework for each row execute function app.audit();

-- Can this student work on it now?
create function app.homework_asked(p_homework uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.homework h where h.id = p_homework and h.withdrawn_at is null
    and (h.audience = 'group' or exists (select 1 from public.submissions s where s.homework_id = h.id and s.student_id = p_student)));
$$;
-- Does it count for this student? What was handed in always does.
create function app.homework_expected(p_homework uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.homework_asked(p_homework, p_student) or exists (select 1 from public.submissions s
    where s.homework_id = p_homework and s.student_id = p_student and s.status in ('submitted', 'reviewed'));
$$;
-- The same for whoever is signed in: the student, or a parent.
create function app.homework_for_me(p_homework uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.my_student_ids() x(id) where app.homework_expected(p_homework, x.id));
$$;
revoke all on function app.homework_asked(uuid, uuid), app.homework_expected(uuid, uuid), app.homework_for_me(uuid) from public, anon;
grant execute on function app.homework_for_me(uuid) to authenticated;

-- assignments and assignment materials follow: their policies read homework under this one
alter policy homework_select on public.homework using (
  center_id = (select app.my_center('{owner,admin,academic_manager}'::public.member_role[]))
  or group_id = any (array(select app.my_taught_group_ids()))
  or (group_id = any (array(select app.my_class_group_ids())) and ((audience = 'group' and withdrawn_at is null) or app.homework_for_me(id))));

select app.p11_patch('app.can_hear_audio(text)', $o$app.can_see_group(h.group_id)$o$,
  $n$app.can_see_group(h.group_id) and (app.is_staff(h.center_id) or app.is_mentor_of_group(h.group_id) or app.homework_for_me(h.id))$n$);
create or replace function app.notify_homework() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  if new.audience <> 'group' then return new; end if;   -- set_homework tells the chosen students
  select a.title into v_title from public.assignments a where a.id = new.assignment_id;
  perform app.notify(new.center_id, app.group_audience(new.group_id, false), 'homework_new', 'New homework',
    format('%s, due %s.', v_title, app.tz_text(new.due_at)),
    jsonb_build_object('title', v_title, 'homework_id', new.id, 'due', new.due_at));
  return new;
end $$;

-- The one way homework is set. p_students null: everyone in the group, also who joins later.
create function public.set_homework(p_assignment uuid, p_group uuid, p_due_at timestamptz, p_note text default null, p_students uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_a public.assignments; v_g public.groups; v_id uuid; v_by uuid; v_to uuid[];
begin
  select * into v_a from public.assignments where id = p_assignment for share;
  select * into v_g from public.groups where id = p_group;
  if v_a.id is null or v_g.id is null or v_a.center_id <> v_g.center_id then perform app.forbid(); end if;
  if not app.can_teach_group(p_group) then perform app.forbid(); end if;
  if v_a.status <> 'approved' then raise exception 'assignment must be approved first'; end if;
  if p_due_at is null or p_due_at <= now() then raise exception 'due date must be in the future'; end if;
  if length(coalesce(p_note, '')) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  select coalesce(array_agg(distinct e.student_id), '{}') into v_to from public.enrollments e
   where e.group_id = p_group and e.status = 'active' and (p_students is null or e.student_id = any (p_students));
  if p_students is not null then
    if cardinality(v_to) = 0 then raise exception 'Choose at least one student.'; end if;
    if cardinality(v_to) <> (select count(distinct x) from unnest(p_students) x) then
      raise exception 'Someone you chose is not in this group any more. Reload the page.';
    end if;
  end if;

  v_by := app.my_staff_membership(v_g.center_id);
  insert into public.homework (center_id, assignment_id, group_id, assigned_by, due_at, note, audience)
  values (v_g.center_id, p_assignment, p_group, v_by, p_due_at, nullif(btrim(p_note), ''), case when p_students is null then 'group' else 'students' end)
  returning id into v_id;
  insert into public.submissions (center_id, homework_id, student_id) select v_g.center_id, v_id, x from unnest(v_to) x;
  insert into public.activities (center_id, student_id, type, title, detail, actor_id, ref_id)
  select v_g.center_id, x, 'homework', 'Homework assigned', v_a.title, v_by, v_id from unnest(v_to) x;
  if p_students is not null then
    perform app.notify(v_g.center_id, array(select s.membership_id from public.students s where s.id = any (v_to) and s.membership_id is not null),
      'homework_new', 'New homework', format('%s, due %s.', v_a.title, app.tz_text(p_due_at)),
      jsonb_build_object('title', v_a.title, 'homework_id', v_id, 'due', p_due_at));
  end if;
  return v_id;
end $$;
revoke all on function public.set_homework(uuid, uuid, timestamptz, text, uuid[]) from public, anon;
grant execute on function public.set_homework(uuid, uuid, timestamptz, text, uuid[]) to authenticated;

create or replace function public.assign_homework(p_assignment uuid, p_group uuid, p_due_at timestamptz) returns uuid
language sql security invoker set search_path = '' as $$ select public.set_homework(p_assignment, p_group, p_due_at); $$;
create or replace function public.assign_assignment(p_assignment uuid, p_group uuid, p_due_at timestamptz, p_note text default null) returns uuid
language sql security invoker set search_path = '' as $$ select public.set_homework(p_assignment, p_group, p_due_at, p_note); $$;

-- assign_library_item takes the chosen students too
do $$
declare v text := pg_get_functiondef('public.assign_library_item(uuid,text,uuid,timestamptz,text)'::regprocedure); w text := v;
begin
  w := replace(w, 'p_instructions text DEFAULT NULL::text)', 'p_instructions text DEFAULT NULL::text, p_students uuid[] DEFAULT NULL::uuid[])');
  w := replace(w, 'v_hw := public.assign_homework(v_assignment, p_group, p_due_at);', 'v_hw := public.set_homework(v_assignment, p_group, p_due_at, p_instructions, p_students);');
  w := replace(w, E'  update public.homework set note = nullif(trim(p_instructions), '''') where id = v_hw;\n', '');
  if w not like '%p_students);%' or w like '%update public.homework%' then raise exception '0099: assign_library_item is not what it was'; end if;
  drop function public.assign_library_item(uuid, text, uuid, timestamptz, text);
  execute w;
end $$;
revoke all on function public.assign_library_item(uuid, text, uuid, timestamptz, text, uuid[]) from public, anon;
grant execute on function public.assign_library_item(uuid, text, uuid, timestamptz, text, uuid[]) to authenticated;

-- what counts homework
select app.p11_patch('app.risk_rows(uuid,date,boolean)', $o$where h.due_at >= w.since and h.due_at < least(w.till, now())$o$,
  $n$where h.due_at >= w.since and h.due_at < least(w.till, now()) and app.homework_expected(h.id, st.id)$n$);
select app.p11_patch('public.mentor_kpis(uuid,date,date)', $o$where e.group_id = h.group_id and e.status = 'active') as expected$o$,
  $n$where e.group_id = h.group_id and e.status = 'active' and app.homework_expected(h.id, e.student_id)) as expected$n$);
select app.p11_patch(f::regprocedure, $o$where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active')$o$,
  $n$where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active') and app.homework_expected(h.id, p_student)$n$)
  from unnest(array['public.tg_child_homework(bigint,uuid)', 'public.tg_child_results(bigint,uuid)']) f;
select app.p11_patch(f::regprocedure, $o$where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to$o$,
  $n$where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to and app.homework_expected(h.id, s.id)$n$, 2)
  from unnest(array['app.send_weekly_reports(uuid,date)', 'app.close_study_week(uuid,date)']) f;

-- ------------------------------------------------------------------ 2. deadline, note, withdrawing
create function public.change_homework(p_homework uuid, p_due_at timestamptz, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.homework; v_title text;
begin
  select * into h from public.homework where id = p_homework for update;
  if h.id is null or not app.can_teach_group(h.group_id) then perform app.forbid(); end if;
  if h.withdrawn_at is not null then raise exception 'This homework was withdrawn.'; end if;
  if length(coalesce(p_note, '')) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_due_at is null or (p_due_at is distinct from h.due_at and p_due_at <= now()) then raise exception 'due date must be in the future'; end if;
  if p_due_at = h.due_at and nullif(btrim(p_note), '') is not distinct from h.note then return; end if;
  update public.homework set due_at = p_due_at, note = nullif(btrim(p_note), '') where id = h.id;
  if p_due_at <> h.due_at then
    select a.title into v_title from public.assignments a where a.id = h.assignment_id;
    perform app.notify(h.center_id, app.homework_waiting(h.id), 'homework_moved', 'New deadline',
      format('%s, due %s.', v_title, app.tz_text(p_due_at)), jsonb_build_object('title', v_title, 'homework_id', h.id, 'due', p_due_at));
  end if;
end $$;

-- the logins of the students who still have to hand it in
create function app.homework_waiting(p_homework uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct s.membership_id), '{}') from public.homework h
    join public.enrollments e on e.group_id = h.group_id and e.status = 'active' join public.students s on s.id = e.student_id
   where h.id = p_homework and s.membership_id is not null and app.homework_asked(h.id, s.id)
     and not exists (select 1 from public.submissions x where x.homework_id = h.id and x.student_id = s.id and x.status in ('submitted', 'reviewed'));
$$;
revoke all on function app.homework_waiting(uuid) from public, anon;

create function public.withdraw_homework(p_homework uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.homework; v_title text; v_to uuid[];
begin
  select * into h from public.homework where id = p_homework for update;
  if h.id is null or not app.can_teach_group(h.group_id) then perform app.forbid(); end if;
  if h.withdrawn_at is not null then return; end if;
  if length(p_reason) > 500 then raise exception 'Keep the reason under 500 characters.'; end if;
  v_to := app.homework_waiting(h.id);
  update public.homework set withdrawn_at = now(), withdrawn_by = app.my_staff_membership(h.center_id), withdrawn_reason = nullif(btrim(p_reason), '') where id = h.id;
  -- nothing was written in these; whatever a student wrote stays
  delete from public.submissions where homework_id = h.id and status = 'not_started';
  select a.title into v_title from public.assignments a where a.id = h.assignment_id;
  perform app.notify(h.center_id, v_to, 'homework_withdrawn', 'Homework withdrawn', v_title,
    jsonb_strip_nulls(jsonb_build_object('title', v_title, 'reason', nullif(btrim(p_reason), ''))));
end $$;
revoke all on function public.change_homework(uuid, timestamptz, text), public.withdraw_homework(uuid, text) from public, anon;
grant execute on function public.change_homework(uuid, timestamptz, text), public.withdraw_homework(uuid, text) to authenticated;

-- a test that was withdrawn while a student sat it is not handed in by the clock
select app.p11_patch('app.close_expired_exams()', $o$where status = 'in_progress' and deadline_at < now() - interval '15 seconds'$o$,
  $n$where status = 'in_progress' and deadline_at < now() - interval '15 seconds'
              and not exists (select 1 from public.homework h where h.id = homework_id and h.withdrawn_at is not null)$n$);
select app.p11_patch('app.my_exam(uuid)', $o$if h.exam is null then raise$o$,
  $n$if h.withdrawn_at is not null then raise exception 'This homework was withdrawn.'; end if;
  if not app.homework_asked(h.id, v_student) then perform app.forbid(); end if;
  if h.exam is null then raise$n$);

-- ------------------------------------------------------------------ 3. correction
alter table public.submissions
  add column attempt smallint not null default 1 check (attempt between 1 and 20),
  add column returned_at timestamptz,
  add column return_note text check (length(return_note) <= 2000),
  add column first_submitted_at timestamptz,   -- set when it is first returned: a correction does not make work late
  add check ((returned_at is null) = (attempt = 1));

-- Work that is out for correction was handed in: it is not missed, and not late.
select app.p11_patch('app.risk_rows(uuid,date,boolean)', $o$sb.status in ('submitted', 'reviewed')))::int as missed$o$,
  $n$(sb.status in ('submitted', 'reviewed') or sb.attempt > 1)))::int as missed$n$);
select app.p11_patch('public.mentor_kpis(uuid,date,date)', $o$s.status in ('submitted','reviewed')) as handed_in$o$,
  $n$(s.status in ('submitted','reviewed') or s.attempt > 1)) as handed_in$n$);
select app.p11_patch('app.send_weekly_reports(uuid,date)', $o$sb.status in ('submitted', 'reviewed'))::int as hw_done$o$,
  $n$(sb.status in ('submitted', 'reviewed') or sb.attempt > 1))::int as hw_done$n$);
select app.p11_patch('app.close_study_week(uuid,date)', $o$sb.status in ('submitted', 'reviewed') and sb.submitted_at <= h.due_at)::int as hw_done$o$,
  $n$(sb.status in ('submitted', 'reviewed') or sb.attempt > 1) and coalesce(sb.first_submitted_at, sb.submitted_at) <= h.due_at)::int as hw_done$n$);
select app.p11_patch('public.tg_child_homework(bigint,uuid)', $o$'late', sb.submitted_at is null and h.due_at < now()$o$,
  $n$'late', sb.submitted_at is null and coalesce(sb.attempt, 1) = 1 and h.due_at < now()$n$);
select app.p11_patch('public.tg_child_results(bigint,uuid)', $o$'done', count(sb.id) filter (where sb.status in ('submitted','reviewed'))$o$,
  $n$'done', count(sb.id) filter (where sb.status in ('submitted','reviewed') or sb.attempt > 1)$n$);
do $$
declare v text := pg_get_viewdef('public.student_overview'::regclass); w text; o text[] := (select reloptions from pg_class where oid = 'public.student_overview'::regclass);
begin
  w := regexp_replace(v, 'FROM submissions sb\s+WHERE \(sb\.student_id = s\.id\)',
    'FROM submissions sb JOIN homework h ON h.id = sb.homework_id WHERE sb.student_id = s.id AND (h.withdrawn_at IS NULL OR sb.status IN (''submitted'', ''reviewed''))');
  w := replace(w, 'FILTER (WHERE (sb.status = ANY (ARRAY[''submitted''::submission_status, ''reviewed''::submission_status])))',
    'FILTER (WHERE sb.status IN (''submitted'', ''reviewed'') OR sb.attempt > 1)');
  if w not like '%withdrawn_at%' or w not like '%sb.attempt > 1%' then raise exception '0099: student_overview is not what it was'; end if;
  set local search_path = public;
  execute format('create or replace view public.student_overview with (%s) as %s', coalesce(array_to_string(o, ', '), 'security_invoker=true'), w);
end $$;
set local search_path to default;

create table public.submission_attempts (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null,
  submission_id uuid not null,
  attempt smallint not null,
  answers jsonb not null,
  marks jsonb not null default '{}',          -- as they were counted then: question id to earned and total
  score numeric(5,2),
  band numeric(2,1),
  feedback text,
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  reviewed_via public.assessment_release_kind,
  release_id uuid,
  return_note text not null,
  returned_by uuid not null,
  returned_at timestamptz not null default now(),
  audio_purged_at timestamptz,
  unique (submission_id, attempt),
  foreign key (submission_id, center_id) references public.submissions (id, center_id) on delete cascade,
  foreign key (release_id, center_id) references public.assessment_releases (id, center_id) on delete set null (release_id),
  foreign key (reviewed_by, center_id) references public.memberships (id, center_id),
  foreign key (returned_by, center_id) references public.memberships (id, center_id)
);
create index submission_attempts_center_idx on public.submission_attempts (center_id);
create index submission_attempts_submission_fkx on public.submission_attempts (submission_id, center_id);
create index submission_attempts_reviewed_by_fkx on public.submission_attempts (reviewed_by, center_id);
create index submission_attempts_returned_by_fkx on public.submission_attempts (returned_by, center_id);
create index submission_attempts_release_fkx on public.submission_attempts (release_id, center_id);
alter table public.submission_attempts enable row level security;
create policy aal_required on public.submission_attempts as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
-- whoever sees the submission: its student, their parents, the group's mentor, the centre's staff
create policy submission_attempts_select on public.submission_attempts for select to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id));
revoke all on public.submission_attempts from public, anon, authenticated;
grant select on public.submission_attempts to authenticated;

-- a recording that belongs to a returned attempt cannot be deleted or replaced
select app.p11_patch('app.can_record_speaking(text)', $o$where m.id = app.acting_membership() and m.status = 'active'$o$,
  $n$where m.id = app.acting_membership() and m.status = 'active' and app.homework_asked(h.id, s.id)
      and not exists (select 1 from public.submission_attempts t join public.submissions sb on sb.id = t.submission_id, jsonb_each_text(t.answers) e
                      where sb.homework_id = h.id and sb.student_id = s.id and e.value = p_name)$n$);

create function public.return_submission(p_submission uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.submissions; h public.homework; r public.assessment_releases; v_title text; v_note text := nullif(btrim(p_note), ''); v_me uuid; v_marks jsonb;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;
  select * into h from public.homework where id = s.homework_id;
  if h.withdrawn_at is not null then raise exception 'This homework was withdrawn.'; end if;
  if h.exam is not null then raise exception 'A timed test cannot be returned. Set it again for this student.'; end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'This work is already with the student.'; end if;
  if not exists (select 1 from public.enrollments e where e.student_id = s.student_id and e.group_id = h.group_id and e.status = 'active') then
    raise exception 'This student is not in the group any more.';
  end if;
  if v_note is null then raise exception 'Say what to correct.'; end if;
  if length(v_note) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if s.attempt >= 20 then raise exception 'This work was returned too many times.'; end if;
  v_me := app.my_staff_membership(s.center_id);
  if s.status = 'reviewed' then r := app.current_release(s.id); end if;
  select a.title, app.mark_map(a.content->'questions', coalesce(k.answers, '{}'), s.answers) into v_title, v_marks
    from public.assignments a left join public.assignment_keys k on k.assignment_id = a.id where a.id = h.assignment_id;
  insert into public.submission_attempts (center_id, submission_id, attempt, answers, marks, score, band, feedback, submitted_at, reviewed_by, reviewed_at, reviewed_via,
                                          release_id, return_note, returned_by, audio_purged_at)
  values (s.center_id, s.id, s.attempt, s.answers, coalesce(v_marks, '{}'), s.score, r.band, s.feedback, s.submitted_at, s.reviewed_by, s.reviewed_at, s.reviewed_via, r.id, v_note, v_me,
          (select p.purged_at from public.speaking_audio_purges p where p.submission_id = s.id));
  delete from public.speaking_audio_purges where submission_id = s.id;   -- kept with the attempt; the next recordings have their own turn
  -- an AI check of the old answers has no use any more; its calls stay counted
  update public.assessment_jobs set status = 'cancelled', last_error = 'returned', lease_token = null, lease_until = null, finished_at = now()
   where submission_id = s.id and status in ('pending', 'processing');
  update public.submissions set status = 'in_progress', attempt = attempt + 1, first_submitted_at = coalesce(first_submitted_at, submitted_at), returned_at = clock_timestamp(), return_note = v_note,
         score = null, feedback = null, submitted_at = null, reviewed_by = null, reviewed_at = null, reviewed_via = null where id = s.id;
  perform app.add_activity(s.center_id, s.student_id, 'homework', 'Homework returned for correction', v_title, v_me, s.homework_id);
  perform app.notify(s.center_id, array(select membership_id from public.students where id = s.student_id and membership_id is not null),
    'homework_returned', 'Correct your homework', format('%s: %s', v_title, left(v_note, 300)),
    jsonb_build_object('title', v_title, 'homework_id', s.homework_id, 'note', left(v_note, 300)));
end $$;
revoke all on function public.return_submission(uuid, text) from public, anon;
grant execute on function public.return_submission(uuid, text) to authenticated;

-- results made before the return are history, not the result of the new answers
select app.p11_patch('public.review_submission(uuid,numeric,text,numeric)', $o$where submission_id = p_submission and source = 'ai' order by$o$,
  $n$where submission_id = p_submission and source = 'ai' and created_at > coalesce(v_s.returned_at, '-infinity') order by$n$);
select app.p11_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', $o$if p_score is not null and (p_score < 0$o$,
  $n$if a.created_at <= s.returned_at then raise exception 'This result was changed by someone else. Reload and try again.'; end if;
  if p_score is not null and (p_score < 0$n$);
select app.p11_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', $o$v_cur := app.current_release(p_submission);$o$,
  $n$v_cur := app.current_release(p_submission);
  if v_cur.created_at <= s.returned_at then v_cur := null; end if;$n$);

-- recordings of returned attempts end like the others; a recording the new attempt still uses waits for it
create or replace function public.speaking_audio_due(p_limit integer default 50) returns table (submission_id uuid, paths text[])
language sql stable security definer set search_path = '' as $$
  with d as (select make_interval(days => audio_retention_days) as keep from public.ai_limit_defaults where id and audio_retention_days is not null)
  select * from (
    select s.id, array_agg(s.answers->>(q->>'id'))
    from d, public.submissions s
    join public.homework h on h.id = s.homework_id
    join public.assignments a on a.id = h.assignment_id
    cross join lateral jsonb_array_elements(coalesce(a.content->'questions', '[]'::jsonb)) q
    where s.status = 'reviewed' and s.reviewed_at < now() - d.keep
      and q->>'type' = 'speak' and jsonb_typeof(s.answers->(q->>'id')) = 'string'
      and not exists (select 1 from public.speaking_audio_purges p where p.submission_id = s.id)
    group by s.id
    union all
    select t.submission_id, array_agg(e.value)
    from d, public.submission_attempts t join public.submissions s on s.id = t.submission_id, jsonb_each_text(t.answers) e
    where t.returned_at < now() - d.keep and t.audio_purged_at is null and (app.speak_path(e.value)).student_id = s.student_id
      and not exists (select 1 from jsonb_each_text(s.answers) c where c.value = e.value)
    group by t.submission_id) x
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
create or replace function public.speaking_audio_purged(p_submission uuid, p_paths text[]) returns void
language sql security definer set search_path = '' as $$
  update public.submission_attempts t set audio_purged_at = now()
   where t.submission_id = p_submission and t.audio_purged_at is null
     and exists (select 1 from jsonb_each_text(t.answers) e where e.value = any (p_paths));
  insert into public.speaking_audio_purges (submission_id, center_id, paths)
  select s.id, s.center_id, coalesce(p_paths, '{}') from public.submissions s where s.id = p_submission and s.status = 'reviewed'
     and (cardinality(coalesce(p_paths, '{}')) = 0 or exists (select 1 from jsonb_each_text(s.answers) e where e.value = any (p_paths)))
  on conflict (submission_id) do nothing;
$$;

-- ------------------------------------------------------------------ 4. assignments: drafts, editing, archiving
alter table public.assignments add column revision int not null default 1;

-- saving answers: the questions must be the ones the student sees (p_revision), and a correction must correct something
do $$
declare v text := pg_get_functiondef('public.save_submission(uuid,jsonb,boolean)'::regprocedure); w text := v;
begin
  w := replace(w, 'p_submit boolean DEFAULT false)', 'p_submit boolean DEFAULT false, p_revision integer DEFAULT NULL::integer)');
  w := replace(w, 'v_title text; v_score numeric;', 'v_title text; v_score numeric; v_rev int;');
  w := replace(w, $o$  if v_h.exam is not null then$o$, $n$  if v_h.withdrawn_at is not null then raise exception 'This homework was withdrawn.'; end if;
  if not app.homework_asked(v_h.id, v_student) then perform app.forbid(); end if;
  -- held to the end, so nobody edits the questions in the meantime (update_custom_assignment)
  select revision into v_rev from public.assignments where id = v_h.assignment_id for share;
  if p_revision is not null and p_revision <> v_rev then raise exception 'The questions were changed. Reload the page.'; end if;
  if v_h.exam is not null then$n$);
  w := replace(w, $o$raise exception 'already submitted'; end if;$o$, $n$raise exception 'already submitted'; end if;
  if p_submit and exists (select 1 from public.submission_attempts t where t.submission_id = v_s.id and t.answers = coalesce(p_answers, '{}'::jsonb)) then
    raise exception 'Nothing is corrected yet. Change your answers first.';
  end if;$n$);
  if w not like '%p_revision integer%' or w not like '%v_rev int;%' or w not like '%for share%' or w not like '%Nothing is corrected%' then raise exception '0099: save_submission is not what it was'; end if;
  drop function public.save_submission(uuid, jsonb, boolean);
  execute w;
end $$;
revoke all on function public.save_submission(uuid, jsonb, boolean, integer) from public, anon;
grant execute on function public.save_submission(uuid, jsonb, boolean, integer) to authenticated;
select app.p11_patch('public.start_exam(uuid)', $o$  if s.status = 'not_started' then$o$, $n$  perform 1 from public.homework h join public.assignments a on a.id = h.assignment_id where h.id = p_homework for share of a;
  if s.status = 'not_started' then$n$);

-- A copy uses the recording of the original, and the same script is given the
-- same recording (0082): one recording, any number of the centre's assignments.
select app.p11_patch('public.create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text)',
  $o$    if exists (select 1 from public.assignments where center_id = p_center and content->>'audio_path' = p_audio_path) then
      raise exception 'That audio is already used by another assignment. Generate the audio again.';
    end if;
$o$, '');

create function app.can_edit_assignment(p_assignment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignments a where a.id = p_assignment and a.source in ('upload', 'ai') and app.can_author(a.center_id)
    and (app.is_academic_manager(a.center_id) or a.created_by = app.acting_membership()));
$$;
revoke all on function app.can_edit_assignment(uuid) from public, anon;
grant execute on function app.can_edit_assignment(uuid) to authenticated;

create function public.update_custom_assignment(p_assignment uuid, p_title text, p_skill public.skill, p_level public.cefr_level, p_passage text, p_questions jsonb, p_answers jsonb,
  p_groups jsonb default '[]', p_audio_url text default null, p_audio_path text default null, p_course text default null, p_revision int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.assignments; n public.assignments; v_new uuid;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if a.id is null or not app.can_edit_assignment(p_assignment) then perform app.forbid(); end if;
  if p_revision is not null and p_revision <> a.revision then raise exception 'Someone else changed this assignment. Reload the page.'; end if;
  if a.status = 'archived' then raise exception 'This assignment is archived. Bring it back first.'; end if;
  if exists (select 1 from public.submissions s join public.homework h on h.id = s.homework_id where h.assignment_id = a.id and s.status <> 'not_started') then
    raise exception 'Students have already started this. Save your changes as a copy.';
  end if;
  if not app.is_academic_manager(a.center_id) and exists (select 1 from public.homework h where h.assignment_id = a.id and h.withdrawn_at is null) then
    raise exception 'This is already set as homework. Save your changes as a copy, or withdraw the homework first.';
  end if;
  -- every check and the shape of the content are create_custom_assignment's
  v_new := public.create_custom_assignment(a.center_id, p_title, p_skill, p_level, a.source, p_passage, p_questions, p_answers, p_groups, p_audio_url, p_audio_path,
                                           a.content->>'exam', p_course);
  select * into n from public.assignments where id = v_new;
  update public.assignments set title = n.title, skill = n.skill, level = n.level, course = n.course, content = n.content, status = n.status,
         approved_by = n.approved_by, approved_at = n.approved_at, revision = a.revision + 1 where id = a.id;
  update public.assignment_keys k set answers = x.answers, transcript = x.transcript from public.assignment_keys x where k.assignment_id = a.id and x.assignment_id = v_new;
  delete from public.assignments where id = v_new;
  update public.homework set exam_title = n.title where assignment_id = a.id and exam is not null;
  return a.id;
end $$;

create function public.archive_assignment(p_assignment uuid, p_archived boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.assignments;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if a.id is null or not app.can_edit_assignment(p_assignment) then perform app.forbid(); end if;
  if p_archived = (a.status = 'archived') then return; end if;
  -- homework that is already set goes on; it just cannot be set again
  update public.assignments set status = case when p_archived then 'archived' when a.approved_by is not null then 'approved' else 'pending_approval' end::public.assignment_status where id = a.id;
end $$;
revoke all on function public.update_custom_assignment(uuid, text, public.skill, public.cefr_level, text, jsonb, jsonb, jsonb, text, text, text, int),
  public.archive_assignment(uuid, boolean) from public, anon;
grant execute on function public.update_custom_assignment(uuid, text, public.skill, public.cefr_level, text, jsonb, jsonb, jsonb, text, text, text, int),
  public.archive_assignment(uuid, boolean) to authenticated;

-- Unfinished work of the editor, as the editor keeps it, answers included. Nobody else reads it.
create table public.assignment_drafts (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null references public.centers (id) on delete cascade,
  created_by uuid not null,
  title text not null default '' check (length(title) <= 200),
  source public.assignment_source not null check (source in ('upload', 'ai')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) <= 400000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (created_by, center_id) references public.memberships (id, center_id) on delete cascade
);
create index assignment_drafts_center_idx on public.assignment_drafts (center_id);
create index assignment_drafts_created_by_fkx on public.assignment_drafts (created_by, center_id);
create trigger assignment_drafts_updated_at before update on public.assignment_drafts for each row execute function app.set_updated_at();
alter table public.assignment_drafts enable row level security;
create policy aal_required on public.assignment_drafts as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy assignment_drafts_select on public.assignment_drafts for select to authenticated using (created_by = (select app.acting_membership()));
revoke all on public.assignment_drafts from public, anon, authenticated;
grant select on public.assignment_drafts to authenticated;

create function public.save_assignment_draft(p_center uuid, p_id uuid, p_source public.assignment_source, p_body jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_me uuid;
begin
  if not app.can_author(p_center) then perform app.forbid(); end if;
  if p_source is null or p_source not in ('upload', 'ai') then raise exception 'unsupported source'; end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' or length(p_body::text) > 400000 then raise exception 'This draft is too long to keep.'; end if;
  v_me := app.my_staff_membership(p_center);
  if p_id is not null then
    update public.assignment_drafts set body = p_body, title = left(coalesce(p_body->>'title', ''), 200), source = p_source
     where id = p_id and center_id = p_center and created_by = v_me returning id into v_id;
    if v_id is null then raise exception 'This draft does not exist any more.'; end if;
    return v_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assignment-drafts:' || v_me::text, 0));
  if (select count(*) from public.assignment_drafts where created_by = v_me) >= 50 then
    raise exception 'You have 50 drafts. Finish or delete some first.';
  end if;
  insert into public.assignment_drafts (center_id, created_by, title, source, body)
  values (p_center, v_me, left(coalesce(p_body->>'title', ''), 200), p_source, p_body) returning id into v_id;
  return v_id;
end $$;
create function public.delete_assignment_draft(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.assignment_drafts where id = p_id and created_by = app.acting_membership();
$$;
revoke all on function public.save_assignment_draft(uuid, uuid, public.assignment_source, jsonb), public.delete_assignment_draft(uuid) from public, anon;
grant execute on function public.save_assignment_draft(uuid, uuid, public.assignment_source, jsonb), public.delete_assignment_draft(uuid) to authenticated;

-- a draft keeps its recording
select app.p11_patch('app.audio_unused(text)', $o$and a.content->>'audio_path' = p_name)$o$, $n$and a.content->>'audio_path' = p_name)
     and not exists (select 1 from public.assignment_drafts d where d.center_id = app.audio_center(p_name) and d.body->>'audio_path' = p_name)$n$);

drop function app.p11_patch(regprocedure, text, text, int);
