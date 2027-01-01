-- The Library before and after publishing: is everything students can get reviewed by a person?
-- Reads only, needs 0109. No text, question, answer or name of a person in the result.
--   psql "$DB" -X -f supabase/queries/library-publication.sql
-- STOP: published without a review of exactly what is stored. Hide it, then find out how it got there (library_events).
-- look: written inside Jamy, so there is no import review; somebody has to say who read it. draft: waiting for a reader.
begin transaction read only;
with what as (
  select 'item' as place, i.kind::text as kind, i.status::text, l.external_id, l.reviewed_at, l.reviewed_by, l.imported_by, l.reviewed_fingerprint is not distinct from app.library_fingerprint(i.id, null, true) as same from public.library_items i left join public.library_imports l on l.item_id = i.id
  union all select 'test', t.skill::text, t.status::text, l.external_id, l.reviewed_at, l.reviewed_by, l.imported_by, l.reviewed_fingerprint is not distinct from app.library_fingerprint(null, t.id, true) from public.library_tests t left join public.library_imports l on l.test_id = t.id
  union all select 'set', s.skill::text, s.status::text, l.external_id, l.reviewed_at, l.reviewed_by, l.imported_by, l.reviewed_fingerprint is not distinct from app.library_fingerprint(null, s.id, true) from public.library_sets s left join public.library_imports l on l.set_id = s.id)
select case when status = 'published' and external_id is not null and (reviewed_at is null or reviewed_by is null or not same) then 'STOP'
            when status = 'published' and external_id is null then 'look' when status = 'published' then 'ok' else status end as state,
       place, kind, count(*) as n, count(*) filter (where reviewed_at is not null and same) as reviewed,
       count(*) filter (where reviewed_by = imported_by) as read_by_who_imported,
       left(string_agg(external_id, ', ' order by external_id) filter (where status = 'published' and (reviewed_at is null or not same)), 300) as which
  from what group by 1, 2, 3 order by array_position(array['STOP', 'look', 'ok', 'draft', 'hidden'], case when status = 'published' and external_id is not null and (reviewed_at is null or reviewed_by is null or not same) then 'STOP' when status = 'published' and external_id is null then 'look' when status = 'published' then 'ok' else status end), 2, 3;
rollback;
