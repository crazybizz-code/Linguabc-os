-- 0108: students see right answers when their teacher shows them, not when they hand in.
--
-- my_homework_result gave the whole key (answers, explanations, script) and what was right or wrong to every student at the moment
-- of handing in, while others still worked. Now a student gets the score at once, and the rest only when both are true:
--   1. the homework is closed: the deadline has passed, or everyone it is asked of has handed it in; and
--   2. a mentor of the group or an academic manager showed the answers (release_homework_answers).
-- Both are looked at every time: a later deadline, or a new student in an open group, hides them again by itself.
-- Model answers and notes for teachers have a place of their own (assignment_keys.staff_notes). A student gets a model answer only
-- when a mentor shows the model answers of a closed homework, as a second decision; notes for teachers never.
-- For ALL homework, not only the Library's. The score, the band and a mentor's marks and comments come as before.
-- ROWS: homework that is closed when this file is applied counts as shown, so results students already saw don't disappear.
-- Homework that is still open: whoever handed in saw the answers before; now they wait for the teacher.
-- The older app works with it (the student sees no key). Needs 0099 and 0102. Way back: supabase/rollback/0108_answer_release.down.sql.

alter table public.homework
  add column answers_released_at timestamptz,
  add column answers_released_by uuid,          -- empty: closed before this rule
  add column models_released_at timestamptz,
  add column models_released_by uuid,
  add constraint homework_answers_released_by_fkey foreign key (answers_released_by, center_id) references public.memberships (id, center_id),
  add constraint homework_models_released_by_fkey foreign key (models_released_by, center_id) references public.memberships (id, center_id),
  add constraint homework_released_check check (answers_released_by is null or answers_released_at is not null),
  add constraint homework_models_check check ((models_released_at is null) = (models_released_by is null));
create index homework_answers_released_by_fkx on public.homework (answers_released_by, center_id) where answers_released_by is not null;
create index homework_models_released_by_fkx on public.homework (models_released_by, center_id) where models_released_by is not null;

-- {"teacher": "...", "models": {"q1": "..."}}: read by whoever may read the key, never sent with it
alter table public.assignment_keys add column staff_notes jsonb not null default '{}' check (jsonb_typeof(staff_notes) = 'object');

-- how many of the students it is asked of have not handed it in: those of the group, and whoever has it open
create function app.homework_open_count(p_homework uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select e.student_id from public.homework h join public.enrollments e on e.group_id = h.group_id and e.status = 'active' where h.id = p_homework and app.homework_asked(h.id, e.student_id)
    union select s.student_id from public.submissions s join public.homework h on h.id = s.homework_id where h.id = p_homework and h.withdrawn_at is null and s.status = 'in_progress') x
   where not exists (select 1 from public.submissions s where s.homework_id = p_homework and s.student_id = x.student_id and s.status in ('submitted', 'reviewed'));
$$;
-- Closed: the deadline is over (and nobody is still inside a test), or nobody has anything left to hand in.
create function app.homework_closed(p_homework uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select h.withdrawn_at is not null
      or (h.due_at <= now() and not exists (select 1 from public.submissions s where s.homework_id = h.id and s.status = 'in_progress' and s.deadline_at > now()))
      or (app.homework_open_count(h.id) = 0 and exists (select 1 from public.submissions s where s.homework_id = h.id and s.status in ('submitted', 'reviewed')))
    from public.homework h where h.id = p_homework), false);
$$;
revoke all on function app.homework_open_count(uuid), app.homework_closed(uuid) from public, anon, authenticated;

-- p_what: 'answers' (key, explanations, script, right and wrong) or 'models' (model answers). p_show false: hide them again.
create function public.release_homework_answers(p_homework uuid, p_what text, p_show boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.homework; v_me uuid;
begin
  select * into h from public.homework where id = p_homework for update;
  if h.id is null or not app.can_teach_group(h.group_id) then perform app.forbid(); end if;
  if p_show is null or p_what is null or p_what not in ('answers', 'models') then raise exception 'Choose what to show.'; end if;
  if p_show and not app.homework_closed(h.id) then raise exception 'Answers can be shown after the deadline, or when everyone has handed in.'; end if;
  v_me := app.my_staff_membership(h.center_id);
  if p_what = 'answers' then
    if p_show = (h.answers_released_at is not null) then return; end if;
    update public.homework set answers_released_at = case when p_show then now() end, answers_released_by = case when p_show then v_me end where id = h.id;
  else
    if p_show and not exists (select 1 from public.assignment_keys k, jsonb_each_text(coalesce(k.staff_notes->'models', '{}')) m where k.assignment_id = h.assignment_id and btrim(m.value) <> '') then
      raise exception 'This homework has no model answers.'; end if;
    if p_show = (h.models_released_at is not null) then return; end if;
    update public.homework set models_released_at = case when p_show then now() end, models_released_by = case when p_show then v_me end where id = h.id;
  end if;
end $$;

-- What the teacher has to know before showing them.
create function public.homework_answer_state(p_homework uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h public.homework; k public.assignment_keys; a public.assignments;
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null or not (app.is_staff(h.center_id) or app.can_teach_group(h.group_id)) then perform app.forbid(); end if;
  select * into k from public.assignment_keys where assignment_id = h.assignment_id;
  select * into a from public.assignments where id = h.assignment_id;
  return jsonb_build_object('closed', app.homework_closed(h.id), 'waiting', app.homework_open_count(h.id),
    'answers', app.has_answers(k.answers, k.transcript), 'answers_at', h.answers_released_at, 'by_rule', h.answers_released_at is not null and h.answers_released_by is null,
    'models', exists (select 1 from jsonb_each_text(coalesce(k.staff_notes->'models', '{}')) m where btrim(m.value) <> ''), 'models_at', h.models_released_at,
    -- the same work in other groups that are not finished with it: their students would hear the answers
    'elsewhere', (select count(*) from public.homework o where o.id <> h.id and o.center_id = h.center_id and o.withdrawn_at is null and not app.homework_closed(o.id)
                    and (o.assignment_id = h.assignment_id or exists (select 1 from public.assignments b where b.id = o.assignment_id
                          and (b.library_item_id = a.library_item_id or b.library_test_id = a.library_test_id)))));
end $$;

/** Is there anything in this key a student could learn an answer from? */
create function app.has_answers(p_answers jsonb, p_transcript text) returns boolean language sql immutable set search_path = '' as $$
  select btrim(coalesce(p_transcript, '')) <> '' or exists (select 1 from jsonb_each(coalesce(p_answers, '{}')) e
    where jsonb_typeof(e.value) = 'object' and (e.value ? 'answer' or e.value ? 'accepted' or btrim(coalesce(e.value->>'explanation', '')) <> ''));
$$;
revoke all on function app.has_answers(jsonb, text) from public, anon, authenticated;
revoke all on function public.release_homework_answers(uuid, text, boolean), public.homework_answer_state(uuid) from public, anon;
grant execute on function public.release_homework_answers(uuid, text, boolean), public.homework_answer_state(uuid) to authenticated;

create function app.p20_patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then raise exception '0108: expected "%" once in %', p_old, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;
select app.p20_patch('public.my_homework_result(uuid)', $o$v_extra jsonb := '{}'::jsonb;$o$, $n$v_extra jsonb := '{}'::jsonb;
        v_closed boolean; v_show boolean; v_notes jsonb;$n$);
select app.p20_patch('public.my_homework_result(uuid)', $o$  if v_s.status = 'submitted' and app.needs_review$o$, $n$  v_closed := app.homework_closed(p_homework);
  v_show := v_closed and v_h.answers_released_at is not null;
  if v_closed and v_h.models_released_at is not null then
    select k.staff_notes->'models' into v_notes from public.assignment_keys k where k.assignment_id = v_h.assignment_id;
  end if;

  if v_s.status = 'submitted' and app.needs_review$n$);
select app.p20_patch('public.my_homework_result(uuid)', $o$    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))$o$, $n$    'key', case when v_show then v_k end, 'marks', case when v_show then app.mark_map(v_q, v_k, v_s.answers) end)
    || case when not v_show and app.has_answers(v_k, v_t) then '{"answers_hidden": true}'::jsonb else '{}'::jsonb end
    || case when v_notes is not null then jsonb_build_object('models', v_notes) else '{}'::jsonb end$n$);
select app.p20_patch('public.my_homework_result(uuid)', $o$case when v_t is not null then jsonb_build_object('transcript', v_t)$o$, $n$case when v_t is not null and v_show then jsonb_build_object('transcript', v_t)$n$);
drop function app.p20_patch(regprocedure, text, text);

-- Students' own practice is closed for now: it says which answers are right, also of an article that a mentor sets as homework tomorrow.
-- Results of earlier practice stay. An article or podcast, with its transcript, is read only where a mentor put it into the course.
revoke execute on function public.practice_library_item(text, jsonb) from authenticated;
alter policy library_items_select on public.library_items
  using ((select app.is_platform_admin()) or (status = 'published' and ((select app.is_any_staff())
    or exists (select 1 from public.learning_materials m where m.library_item_id = library_items.id))));

-- closed already: as students saw it
alter table public.homework disable trigger homework_audit;
update public.homework set answers_released_at = now() where app.homework_closed(id);
alter table public.homework enable trigger homework_audit;
