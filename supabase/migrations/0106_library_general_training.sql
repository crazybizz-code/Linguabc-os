-- 0106: an imported Reading test says which IELTS it is.
-- 0101 gave library_tests a course and General Training its own band table, but the import (0094) did not know about it: every
-- imported Reading test was stored as Academic, 30 right answers of 40 became 7.0 instead of 6.0, and the reviewer could not see it.
-- Now the entry has to say it, it is stored, it is in the report, and it is part of what the reviewer signs.
-- No row changes. An Academic test keeps its hash and its fingerprint, so imports and reviews made before stay valid. One that was
-- set to General Training by hand shows as edited and, while it is not published, is reviewed again. Needs 0094 and 0101.
-- Way back: supabase/rollback/0106_library_general_training.down.sql.
create function app.p18_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then raise exception '0106: expected "%" % times in %', p_old, p_times, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- never guessed: a file without it is refused
select app.p18_patch('app.check_library_import(jsonb)', $o$    if e - array['external_id', 'material', 'revision', 'title', 'level', 'sections',$o$,
  $n$    if m = 'reading_test' and not coalesce(e->>'course' in ('ielts_academic', 'ielts_general'), false) then raise exception 'Say which IELTS this Reading test is: Academic or General Training.'; end if;
    if (case when m = 'reading_test' then e - 'course' else e end) - array['external_id', 'material', 'revision', 'title', 'level', 'sections',$n$);

-- another kind: another content, and a review of the old kind does not count
select app.p18_patch('app.library_fingerprint(text,uuid,boolean)', 'with ordinality y(s, o)))',
  $n$with ordinality y(s, o))) || case when t.skill = 'reading' and t.course = 'ielts_general' then '["ielts_general"]'::jsonb else '[]'::jsonb end$n$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $o$(e - 'external_id' - 'revision')::text$o$,
  $n$(e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text$n$, 2);
-- the same test as the other kind is still the same test
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', 'where x.content_hash = v_hash and x.external_id <> v_ext;',
  $n$where x.external_id <> v_ext and x.content_hash in (v_hash, encode(sha256(convert_to((case e->>'course' when 'ielts_general' then e - 'course' else e || '{"course": "ielts_general"}' end - 'external_id' - 'revision')::text, 'UTF8')), 'hex')) limit 1;$n$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $o$'title', left(e->>'title', 200),
      'action',$o$, $n$'title', left(e->>'title', 200),
      'course', case when m = 'reading_test' then left(e->>'course', 20) end, 'action',$n$);
select app.p18_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', $o$update public.library_tests set title = btrim(e->>'title'),$o$,
  $n$update public.library_tests set course = coalesce(e->>'course', 'ielts_academic'), title = btrim(e->>'title'),$n$);
drop function app.p18_patch(regprocedure, text, text, int);
