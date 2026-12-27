-- Read only. Before the app with the option fix (docs/LIBRARY-IMPORT.md) goes
-- live: whose answer options will look different? The old rule cut "A ", "I ",
-- "15 " off every option; the new one only a marker the whole list counts up.
--   gets_its_words_back: "15 minutes" was shown as "minutes". Good.
--   look_at_it:          a dot or bracket after the marker, but the list does
--                        not count up (A. C. B.): the marker is shown now too.
with lists as (
  select 'library item ' || i.id as place, q->>'id' as question, q->'options' as o from public.library_items i, jsonb_array_elements(i.questions) q
  union all select 'library test ' || t.title, q->>'id', q->'options' from public.library_tests t, jsonb_array_elements(t.sections) s, jsonb_array_elements(coalesce(s->'questions', '[]')) q
  union all select 'library test ' || t.title, g->>'id', g->'options' from public.library_tests t, jsonb_array_elements(t.sections) s, jsonb_array_elements(coalesce(s->'groups', '[]')) g
  union all select 'homework ' || a.id, q->>'id', q->'options' from public.assignments a, jsonb_array_elements(coalesce(a.content->'questions', '[]')) q
  union all select 'homework ' || a.id, g->>'id', g->'options' from public.assignments a, jsonb_array_elements(coalesce(a.content->'groups', '[]')) g
), marks as (
  select place, question, i, x ~ '^\s*([A-Z]|[ivx]{1,4}|[0-9]{1,2})\s*[.)]?\s+\S' as cut_before, m[1] as mark, coalesce(m[2], '') <> '' as dot
  from lists, jsonb_array_elements_text(case when jsonb_typeof(o) = 'array' then o else '[]' end) with ordinality y(x, i)
  left join lateral regexp_match(x, '^\s*([A-Za-z]|[ivx]{1,5}|[IVX]{2,5}|[0-9]{1,2})\s*([.)]?)\s+\S') m on true
), judged as (
  select place, question, bool_or(cut_before) as cut_before, bool_or(cut_before and dot) as dotted,
    count(*) > 1 and (bool_and(coalesce(mark = chr(64 + i::int), false)) or bool_and(coalesce(mark = chr(96 + i::int) and dot, false))
      or bool_and(coalesce(mark = lower(btrim(to_char(i, 'RN'))), false)) or bool_and(coalesce(mark = btrim(to_char(i, 'RN')) and dot, false)) or bool_and(coalesce(mark = i::text and dot, false))) as counts_up
  from marks group by place, question
)
select case when dotted then 'look_at_it' else 'gets_its_words_back' end as change, place, question from judged where cut_before and not counts_up order by 1 desc, 2, 3;
