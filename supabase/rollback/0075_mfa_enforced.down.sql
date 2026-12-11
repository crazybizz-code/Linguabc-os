do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_policies where policyname = 'aal_required' loop
    execute format('drop policy aal_required on %I.%I', r.schemaname, r.tablename);
  end loop;
  for r in
    select p.oid from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname in ('public', 'app') and p.prokind = 'f'
      and p.prosrc like '%app.current_uid()%' and p.proname not in ('aal_ok', 'current_uid')
  loop
    execute replace(pg_get_functiondef(r.oid), 'app.current_uid()', 'auth.uid()');
  end loop;
end $$;
drop function if exists app.current_uid();
drop function if exists app.aal_ok();
