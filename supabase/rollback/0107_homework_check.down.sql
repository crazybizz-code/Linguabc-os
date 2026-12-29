-- Way back from 0107_homework_check: create_custom_assignment as it was, word for word. No row changes.
-- Take 0109 and later back first: the Library's sets use these functions.
CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_exam text DEFAULT NULL::text, p_course text DEFAULT NULL::text, p_files jsonb DEFAULT '[]'::jsonb, p_mixed boolean DEFAULT false, p_transcript text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_me uuid; v_staff boolean := app.is_academic_manager(p_center);
        v_passage text := nullif(btrim(coalesce(p_passage, '')), '');
begin
  if not app.can_author(p_center) then perform app.forbid(); end if;
  if p_source not in ('upload','ai') then raise exception 'unsupported source'; end if;
  if coalesce(length(btrim(p_title)), 0) < 3 then raise exception 'Give the assignment a title.'; end if;
  if length(p_title) > 200 then raise exception 'Keep the title under 200 characters.'; end if;
  if length(coalesce(p_passage, '')) > 30000 then raise exception 'The passage is too long (30,000 characters at most).'; end if;
  if p_mixed and p_exam is not null then raise exception 'A timed test cannot be mixed homework.'; end if;
  if not p_mixed and p_transcript is not null then raise exception 'Only mixed homework has a separate script.'; end if;
  if length(coalesce(p_transcript, '')) > 30000 then raise exception 'The script is too long (30,000 characters at most).'; end if;
  if btrim(coalesce(p_transcript, '')) <> '' and p_audio_path is null and p_audio_url is null then
    raise exception 'The script has no recording. Record it, upload your own, or delete the script.';
  end if;
  if p_audio_url is not null and p_audio_url !~ '^https://' then raise exception 'The audio link must be https.'; end if;
  if p_audio_path is not null then
    if p_audio_url is not null then raise exception 'Use either an audio link or generated audio, not both.'; end if;
    if app.audio_center(p_audio_path) is distinct from p_center
       or not exists (select 1 from storage.objects where bucket_id = 'listening-audio' and name = p_audio_path) then
      raise exception 'The audio file was not found. Generate the audio again.';
    end if;
  end if;
  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  perform app.check_exam(p_exam, p_questions, p_skill);
  perform app.check_files(p_files);
  perform app.check_course(p_course, p_exam, p_questions);
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, course, mixed, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_mixed, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null or p_mixed then v_passage end,
            'exam', p_exam,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'files', case when jsonb_array_length(coalesce(p_files, '[]')) > 0 then p_files end,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'data', x->'data', 'image', x->'image',
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,
                                          'followup', x->'followup',
                                          'select', case when coalesce(x->>'type','mc') = 'multi'
                                                    then to_jsonb(jsonb_array_length(p_answers->(x->>'id')->'answer')) end))
                     order by o)
              from jsonb_array_elements(p_questions) with ordinality t(x, o)))),
          case when v_staff then 'approved' else 'pending_approval' end::public.assignment_status,
          v_me, case when v_staff then v_me end, case when v_staff then now() end)
  returning id into v_id;

  insert into public.assignment_keys (assignment_id, center_id, answers, transcript)
  values (v_id, p_center, coalesce(p_answers, '{}'), case when p_mixed then nullif(btrim(coalesce(p_transcript, '')), '') when p_audio_path is not null then v_passage end);
  return v_id;
end $function$;
drop function app.check_homework(uuid, text, public.skill, text, jsonb, jsonb, jsonb, text, text, text, text, jsonb, boolean, text);
drop function app.homework_content(text, jsonb, jsonb, jsonb, text, text, text, text, jsonb, boolean);
