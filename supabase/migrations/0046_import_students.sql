-- 0046: import students from a spreadsheet (CRM plan, phase 1, item 5).
--
-- A centre moving to LinguABC brings a list of its students, usually from
-- Excel. import_students takes the rows the import page has already read
-- and checked, and adds each one the way the Add student dialog does:
-- student, parent, enrolment and this month's invoice, with the same
-- checks (group in this centre and active, seats left, fee and discount).
--
-- Each row succeeds or fails on its own, and the result says which and
-- why, so one bad row does not stop the other 299. Running the same file
-- twice adds nobody twice: a row whose phone number (or, without a phone,
-- whose name) is already a student in the centre is skipped.
--
-- Families have often paid the current month before the move. With
-- p_this_month = 'paid' that month's invoice is cancelled with the reason
-- "Paid before LinguABC" through void_invoice (0041). A cancelled invoice is
-- never issued again, so automatic billing (0042) starts from next month.
--
-- Students are inserted as active when they have a group, so the leads
-- trigger (0044) does not turn the whole list into leads. A row without a
-- group is saved as a lead, as in the Add student dialog. An open lead
-- with the same phone as an imported student is closed as enrolled.

create function public.import_students(p_center uuid, p_rows jsonb, p_this_month text default 'owed')
returns table (row_no int, student_id uuid, error text)
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb; v_n int; v_name text; v_phone text; v_digits text; v_group public.groups;
  v_branch uuid; v_student uuid; v_enrollment uuid; v_invoice uuid; v_fee bigint; v_discount numeric;
  v_due smallint; v_dob date; v_today date; v_lead public.leads;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_this_month not in ('owed', 'paid') then raise exception 'this month must be owed or paid'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be a list'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'import at most 2,000 rows at a time'; end if;
  v_today := app.local_today();

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_n := coalesce((v_row->>'row')::int, 0);
    v_student := null;
    begin
      v_name := trim(coalesce(v_row->>'full_name', ''));
      if length(v_name) < 2 then raise exception 'name is missing'; end if;
      v_phone := nullif(trim(coalesce(v_row->>'phone', '')), '');
      v_digits := nullif(right(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g'), 9), '');
      if v_digits is not null and exists (
           select 1 from public.students s where s.center_id = p_center
              and right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 9) = v_digits) then
        raise exception 'already a student with this phone number';
      end if;
      if v_digits is null and exists (
           select 1 from public.students s where s.center_id = p_center and lower(s.full_name) = lower(v_name)) then
        raise exception 'already a student with this name';
      end if;
      v_dob := nullif(v_row->>'date_of_birth', '')::date;
      if v_dob is not null and (v_dob > v_today or v_dob < date '1930-01-01') then raise exception 'date of birth is not valid'; end if;

      v_group := null;
      if nullif(v_row->>'group_id', '') is not null then
        select * into v_group from public.groups g where g.id = (v_row->>'group_id')::uuid and g.center_id = p_center;
        if v_group.id is null then raise exception 'group not found in this centre'; end if;
      end if;
      v_branch := coalesce(nullif(v_row->>'branch_id', '')::uuid, v_group.branch_id);
      if v_branch is not null and not exists (select 1 from public.branches b where b.id = v_branch and b.center_id = p_center) then
        raise exception 'branch not found in this centre';
      end if;
      v_fee := nullif(v_row->>'monthly_fee', '')::bigint;
      if v_fee is not null and (v_fee < 0 or v_fee > 1000000000) then raise exception 'monthly fee is not valid'; end if;
      v_discount := coalesce(nullif(v_row->>'discount_percent', '')::numeric, 0);
      if v_discount < 0 or v_discount > 100 or v_discount <> round(v_discount, 2) then
        raise exception 'discount must be between 0 and 100, with at most two decimals';
      end if;
      v_due := coalesce(nullif(v_row->>'due_day', '')::smallint, 5);
      if v_due not between 1 and 28 then raise exception 'due day must be between 1 and 28'; end if;

      insert into public.students (center_id, branch_id, full_name, phone, date_of_birth, status)
      values (p_center, v_branch, v_name, v_phone, v_dob,
              (case when v_group.id is null then 'lead' else 'active' end)::public.student_status)
      returning id into v_student;

      if nullif(trim(coalesce(v_row->>'parent_name', '')), '') is not null then
        insert into public.guardians (center_id, student_id, full_name, phone, relationship, is_primary)
        values (p_center, v_student, trim(v_row->>'parent_name'), nullif(trim(coalesce(v_row->>'parent_phone', '')), ''),
                nullif(trim(coalesce(v_row->>'parent_relationship', '')), ''), true);
      end if;

      if v_group.id is not null then
        v_enrollment := public.enroll_student(v_student, v_group.id, v_fee, v_discount, v_due, v_today);
        if p_this_month = 'paid' then
          select i.id into v_invoice from public.invoices i
           where i.enrollment_id = v_enrollment and i.period = date_trunc('month', v_today)::date and i.status <> 'void';
          if v_invoice is not null then perform public.void_invoice(v_invoice, 'Paid before LinguABC'); end if;
        end if;
        -- An open lead with this phone is the same person: close it as enrolled, so the report counts it.
        if v_digits is not null then
          select * into v_lead from public.leads l
           where l.center_id = p_center and l.phone_digits = v_digits and l.student_id is null
             and l.stage not in ('enrolled', 'lost')
           order by l.created_at desc limit 1 for update;
          if v_lead.id is not null then
            update public.leads set stage = 'enrolled', student_id = v_student, next_follow_up_on = null, updated_at = now()
             where id = v_lead.id returning * into v_lead;
            perform app.lead_event(v_lead, 'converted', 'enrolled', 'Imported from a spreadsheet');
          end if;
        end if;
      end if;

      row_no := v_n; student_id := v_student; error := null;
      return next;
    exception
      when insufficient_privilege then raise;  -- never turn a permission failure into a row error
      when others then
        row_no := v_n; student_id := null; error := sqlerrm;
        return next;
    end;
  end loop;
end $$;

-- The duplicate check (here and in create_lead) compares the last nine
-- digits of each phone; this index keeps it from reading every student.
create index students_phone_digits_idx on public.students
  (center_id, (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9)));

revoke execute on function public.import_students(uuid, jsonb, text) from public, anon;
grant execute on function public.import_students(uuid, jsonb, text) to authenticated;
