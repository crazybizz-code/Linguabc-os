-- Way back from 0108_answer_release. Students get the key at the moment of handing in again, and no model answers.
-- What is lost: who showed which answers and when. Refused while notes for teachers or model answers are stored (0109): take the
-- Library's sets back first, or empty assignment_keys.staff_notes after exporting it.
do $$ begin
  if exists (select 1 from public.assignment_keys where staff_notes <> '{}') then raise exception 'There are model answers or notes for teachers. Export assignment_keys.staff_notes first.'; end if;
end $$;
create function app.p20_patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then raise exception '0108 back: expected "%" once in %', p_old, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;
select app.p20_patch('public.my_homework_result(uuid)', $n$case when v_t is not null and v_show then jsonb_build_object('transcript', v_t)$n$, $o$case when v_t is not null then jsonb_build_object('transcript', v_t)$o$);
select app.p20_patch('public.my_homework_result(uuid)', $n$    'key', case when v_show then v_k end, 'marks', case when v_show then app.mark_map(v_q, v_k, v_s.answers) end)
    || case when not v_show and app.has_answers(v_k, v_t) then '{"answers_hidden": true}'::jsonb else '{}'::jsonb end
    || case when v_notes is not null then jsonb_build_object('models', v_notes) else '{}'::jsonb end$n$, $o$    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))$o$);
select app.p20_patch('public.my_homework_result(uuid)', $n$  v_closed := app.homework_closed(p_homework);
  v_show := v_closed and v_h.answers_released_at is not null;
  if v_closed and v_h.models_released_at is not null then
    select k.staff_notes->'models' into v_notes from public.assignment_keys k where k.assignment_id = v_h.assignment_id;
  end if;

  if v_s.status = 'submitted' and app.needs_review$n$, $o$  if v_s.status = 'submitted' and app.needs_review$o$);
select app.p20_patch('public.my_homework_result(uuid)', $n$v_extra jsonb := '{}'::jsonb;
        v_closed boolean; v_show boolean; v_notes jsonb;$n$, $o$v_extra jsonb := '{}'::jsonb;$o$);
drop function app.p20_patch(regprocedure, text, text);
drop function public.release_homework_answers(uuid, text, boolean), public.homework_answer_state(uuid), app.has_answers(jsonb, text), app.homework_closed(uuid), app.homework_open_count(uuid);
alter table public.assignment_keys drop column staff_notes;
alter table public.homework drop column answers_released_at, drop column answers_released_by, drop column models_released_at, drop column models_released_by;

-- practice opens again, as before
alter policy library_items_select on public.library_items
  using ((status = 'published'::text) OR (select app.is_platform_admin()));
grant execute on function public.practice_library_item(text, jsonb) to authenticated;
