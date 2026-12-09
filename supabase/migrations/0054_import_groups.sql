-- 0054: import groups from a spreadsheet, with their weekly timetable.
--
-- The import page reads and checks the file; import_groups adds each row
-- through create_group (0007), so the same rules apply: mentor of this
-- centre, room created on first use, and lessons generated 12 weeks ahead
-- with the room and mentor clash checks. A course that does not exist yet
-- is created (name as written, a code made from it), because centres keep
-- course names in the same sheet. Each row succeeds or fails on its own;
-- a group whose name is already in the centre is skipped, so running the
-- same file twice adds nothing twice.
--
-- Rollback: supabase/rollback/0054_import_groups.down.sql

-- Names are matched the way the import preview matches them (normaliseHeader
-- in src/lib/import/group-rows.ts): case, apostrophes (Gʻ/G'/G`), dots,
-- dashes and brackets do not matter.
create function app.import_key(p text) returns text
language sql immutable set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p, '')),
         '[ʻʼ''`’‘"]|\.', '', 'g'), '[_\-:()]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;
revoke execute on function app.import_key(text) from public, anon, authenticated;

create function public.import_groups(p_center uuid, p_rows jsonb)
returns table (row_no int, group_id uuid, error text)
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb; v_n int; v_name text; v_branch uuid; v_course uuid; v_mentor uuid; v_code text; v_try int;
  v_days smallint[]; v_group uuid; v_branches int;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be a list'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'import at most 500 groups at a time'; end if;
  select count(*) into v_branches from public.branches where center_id = p_center and status = 'active';

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_n := coalesce((v_row->>'row')::int, 0);
    begin
      v_name := trim(coalesce(v_row->>'name', ''));
      if length(v_name) < 2 then raise exception 'group name is missing'; end if;
      if exists (select 1 from public.groups g where g.center_id = p_center and app.import_key(g.name) = app.import_key(v_name)) then
        raise exception 'already a group with this name';
      end if;

      if coalesce(trim(v_row->>'branch'), '') <> '' then
        select b.id into v_branch from public.branches b
         where b.center_id = p_center and b.status = 'active' and app.import_key(b.name) = app.import_key(v_row->>'branch');
        if v_branch is null then raise exception 'branch not found in this centre'; end if;
      elsif v_branches = 1 then
        select b.id into v_branch from public.branches b where b.center_id = p_center and b.status = 'active';
      else
        raise exception 'choose the branch';
      end if;

      if coalesce(trim(v_row->>'course'), '') = '' then raise exception 'course is missing'; end if;
      select c.id into v_course from public.courses c
       where c.center_id = p_center and (app.import_key(c.name) = app.import_key(v_row->>'course') or app.import_key(c.code) = app.import_key(v_row->>'course'))
       order by (app.import_key(c.name) = app.import_key(v_row->>'course')) desc limit 1;
      if v_course is null then
        v_code := left(upper(trim(both '-' from regexp_replace(trim(v_row->>'course'), '[^[:alnum:]]+', '-', 'g'))), 20);
        if v_code = '' then v_code := 'COURSE'; end if;
        v_try := 1;
        while exists (select 1 from public.courses where center_id = p_center and code = v_code) loop
          v_try := v_try + 1;
          v_code := left(v_code, 17) || '-' || v_try;
        end loop;
        insert into public.courses (center_id, name, code) values (p_center, left(trim(v_row->>'course'), 120), v_code)
        returning id into v_course;
      end if;

      v_mentor := null;
      if coalesce(trim(v_row->>'mentor'), '') <> '' then
        select m.id into v_mentor from public.memberships m
         where m.center_id = p_center and m.role = 'mentor' and m.status in ('active', 'invited')
           and (app.import_key(m.full_name) = app.import_key(v_row->>'mentor') or app.import_key(m.email) = app.import_key(v_row->>'mentor'))
         limit 1;
        if v_mentor is null then raise exception 'teacher not found in this centre'; end if;
      end if;

      select coalesce(array_agg(d::smallint), '{}') into v_days
        from jsonb_array_elements_text(coalesce(v_row->'weekdays', '[]')) d;
      if exists (select 1 from unnest(v_days) d where d not between 1 and 7) then raise exception 'lesson days are not valid'; end if;

      v_group := public.create_group(
        p_center, v_name, v_course, v_branch, v_mentor, nullif(trim(coalesce(v_row->>'room', '')), ''),
        nullif(v_row->>'capacity', '')::int, coalesce(nullif(v_row->>'start_date', '')::date, app.local_today()),
        v_days, nullif(v_row->>'start_time', '')::time, nullif(v_row->>'end_time', '')::time);
      row_no := v_n; group_id := v_group; error := null;
      return next;
    exception when others then
      row_no := v_n; group_id := null; error := sqlerrm;
      return next;
    end;
  end loop;
end $$;

revoke execute on function public.import_groups(uuid, jsonb) from public, anon;
grant execute on function public.import_groups(uuid, jsonb) to authenticated;
