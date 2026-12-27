-- Rollback of 0094_library_import. Restores the schema exactly as it was
-- before (checked by supabase/tests/49c_library_import.sh). Put the older app
-- back first: /platform/library needs these functions.
--
-- The imported items themselves stay, with their keys and their status.
--
-- DATA LOSS: which file each item came from, its review, the import results
-- and the events; and homework's own copy of a library item's text. Homework
-- of an item that is hidden now would lose its text again, so this is REFUSED
-- while there is any: publish those items first.
do $$ begin
  if exists (select 1 from public.assignment_materials m join public.library_items i on i.id = m.library_item_id join public.homework h on h.assignment_id = m.assignment_id where i.status <> 'published') then
    raise exception '0094 rollback: homework uses library items that are hidden or drafts now. Publish them again first.';
  end if;
end $$;
create function app.p9_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0094 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;
do $p$ begin
  perform app.p9_patch('public.save_library_podcast(text, text, text, public.cefr_level, public.cefr_level, text[], jsonb, jsonb, jsonb, jsonb, text, text, int)',
    $o$  if jsonb_array_length(p_questions) > 0 or p_answers <> '{}' then perform app.check_library_questions('podcast', p_questions, p_answers); end if;
$o$, '');
  perform app.p9_patch('public.set_library_podcast_status(text, text)', $o$
    perform app.check_library_publish(p_id, null);$o$, '');
  perform app.p9_patch('public.set_library_test_status(uuid, text)', $o$
    perform app.check_library_publish(null, p_id);$o$, '');
end $p$;
drop function app.p9_patch(regprocedure, text, text);
create or replace function app.podcast_audio_used(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.library_items where audio_path = p_name);
$$;
drop function public.import_library_batch(uuid, jsonb, boolean, jsonb, boolean), public.library_review_state(text), public.review_library_import(text, text, text),
  public.set_library_article_status(text, text), public.delete_library_article(text);
drop trigger library_items_log_status on public.library_items;
drop trigger library_items_log_delete on public.library_items;
drop trigger library_tests_log_status on public.library_tests;
drop trigger library_tests_log_delete on public.library_tests;
drop trigger assignments_keep_material on public.assignments;
drop function app.keep_assignment_material(), app.log_library_status(), app.library_event(text, text, text, uuid, text), app.check_library_publish(text, uuid), app.check_library_ready(text, uuid),
  app.check_library_import(jsonb), app.check_library_questions(text, jsonb, jsonb, jsonb), app.test_questions(jsonb), app.test_groups(jsonb), app.library_fingerprint(text, uuid, boolean),
  app.library_title(text), app.text_grams(text), app.library_text(text, jsonb, jsonb, jsonb);
drop table public.library_events, public.library_imports, public.library_import_batches, public.assignment_materials;
