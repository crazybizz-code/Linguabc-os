-- Way back from 0106_library_general_training. No row changes: tests keep their kind and their band table (0101). A General
-- Training test that is imported again afterwards would be stored as Academic, so put the older app back first and set the kind by hand.
create function app.p18_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then raise exception '0106 back: expected "%" % times in %', p_old, p_times, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $n$update public.library_tests set course = coalesce(e->>'course', 'ielts_academic'), title = btrim(e->>'title'),$n$, $o$update public.library_tests set title = btrim(e->>'title'),$o$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $n$'title', left(e->>'title', 200),
      'course', case when m = 'reading_test' then left(e->>'course', 20) end, 'action',$n$, $o$'title', left(e->>'title', 200),
      'action',$o$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $n$where x.external_id <> v_ext and x.content_hash in (v_hash, encode(sha256(convert_to((case e->>'course' when 'ielts_general' then e - 'course' else e || '{"course": "ielts_general"}' end - 'external_id' - 'revision')::text, 'UTF8')), 'hex')) limit 1;$n$, $o$where x.content_hash = v_hash and x.external_id <> v_ext;$o$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $n$(e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text$n$, $o$(e - 'external_id' - 'revision')::text$o$, 2);
select app.p18_patch('app.library_fingerprint(text,uuid,boolean)', $n$with ordinality y(s, o))) || case when t.skill = 'reading' and t.course = 'ielts_general' then '["ielts_general"]'::jsonb else '[]'::jsonb end$n$, $o$with ordinality y(s, o)))$o$);
select app.p18_patch('app.check_library_import(jsonb)', $n$    if m = 'reading_test' and not coalesce(e->>'course' in ('ielts_academic', 'ielts_general'), false) then raise exception 'Say which IELTS this Reading test is: Academic or General Training.'; end if;
    if (case when m = 'reading_test' then e - 'course' else e end) - array['external_id', 'material', 'revision', 'title', 'level', 'sections',$n$, $o$    if e - array['external_id', 'material', 'revision', 'title', 'level', 'sections',$o$);
drop function app.p18_patch(regprocedure, text, text, int);
