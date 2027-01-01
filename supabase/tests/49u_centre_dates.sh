#!/usr/bin/env bash
# 0112: a missing date is today at the centre, never the database's UTC day. The centre's day is set by hand here, to
# days that are never the real one, so an answer from current_date is always seen. (With a real clock: centre_clock.sh.)
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0112_centre_dates.sql; R=rollback/0112_centre_dates.down.sql
DB=${DB:?run through supabase/tests/run.sh}
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }
shape() { q -c "
  select md5(string_agg(x, E'\n' order by x)) from (
    select pg_get_functiondef(p.oid) || coalesce(array_to_string(array(select unnest(p.proacl)::text order by 1), ','), '-') from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prokind = 'f'
    union all select table_name || column_name || coalesce(column_default, '-') from information_schema.columns where table_schema = 'public'
    union all select relname || coalesce(reloptions::text, '-') || coalesce(relacl::text, '-') || case relkind when 'v' then pg_get_viewdef(oid) else '' end from pg_class where relnamespace = 'public'::regnamespace
    union all select pg_get_triggerdef(oid) from pg_trigger where not tgisinternal) t(x)"; }

# 1. year end, month ends, a leap day, an ordinary day
own=$(q -c "select pg_get_functiondef('app.center_today_of(uuid)'::regprocedure)")
for day in 2030-12-31 2031-01-01 2031-02-28 2031-03-01 2031-04-30 2031-05-01 2032-02-29 2032-03-01 2031-07-15; do
  # both of the centre's clocks: the function 0112 uses, and the ones written out in the billing job and imports
  q -c "create or replace function app.center_today_of(p_center uuid) returns date language sql stable security definer set search_path = '' as \$f\$ select date '$day' \$f\$" \
    -c "create or replace function app.centre_local_date(p_center uuid) returns date language sql stable security definer set search_path = '' as \$f\$ select date '$day' \$f\$" \
    -c "create or replace function app.local_today() returns date language sql stable set search_path = '' as \$f\$ select date '$day' \$f\$"
  body=$(q -c "select pg_get_functiondef('app.auto_bill_center(uuid)'::regprocedure)")
  q -c "${body/now() at time zone v_tz/date \'$day\'}"
  out=$(q -v day="$day" -f tests/centre_dates.psql) || fail "$day"
  q -c "$body"
  [ -z "$out" ] || fail "$day: $out"
done
q -c "$own"

# 2. each centre's own zone, not one zone for all: at any moment one of these two is not on the UTC day
q >/dev/null <<'SQL'
do $$ declare z text; c uuid; b uuid; k uuid; g uuid; s uuid; begin
  foreach z in array array['Pacific/Kiritimati', 'Etc/GMT+12', 'Asia/Samarkand'] loop
    insert into public.centers (name, slug, timezone) values ('Zone', 'zone-' || md5(z), z) returning id into c;
    insert into public.branches (center_id, name) values (c, 'B') returning id into b;
    insert into public.courses (center_id, name, code, default_monthly_fee) values (c, 'K', 'K', 1000) returning id into k;
    insert into public.groups (center_id, branch_id, course_id, name) values (c, b, k, 'G') returning id into g;
    insert into public.students (center_id, full_name) values (c, 'Sam') returning id into s;
    insert into public.enrollments (center_id, student_id, group_id, monthly_fee) values (c, s, g, 1000);
    if exists (select 1 from public.enrollments where student_id = s and start_date <> (now() at time zone z)::date)
       or exists (select 1 from public.students where id = s and joined_on <> (now() at time zone z)::date) then raise exception '% is not on its own day', z; end if;
  end loop; end $$;
SQL

# 3. nothing new may lean on the database's day. These two may: a birthday's upper limit, and a price list kept in UTC (ai_price)
bad=$(q -c "select string_agg(x, ', ') from (
  select p.proname::text from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prokind = 'f'
     and p.proname not in ('update_student', 'set_ai_model_price') and (p.prosrc ~* '\mcurrent_date\M|\mnow\(\)::date' or pg_get_function_arguments(p.oid) ~* 'current_date')
  union all select viewname::text from pg_views where schemaname = 'public' and definition ~* '\mcurrent_date\M'
  union all select table_name || '.' || column_name from information_schema.columns where table_schema = 'public' and column_default ~* 'current_date' and table_name <> 'ai_model_prices') t(x)")
[ -z "$bad" ] || fail "uses the database's day: $bad"

# 4. there and back: exactly as before, twice
back_later; new=$(shape)
rows() { q -c "select (select count(*) || ':' || coalesce(sum(amount), 0) from public.invoices) || ' ' || (select md5(string_agg(i::text, '' order by i.id)) from public.invoices i) || (select md5(string_agg(e::text, '' order by e.id)) from public.enrollments e)"; }
was=$(rows)
q -1 -f "$R" >/dev/null || fail "the way back"; old=$(shape)
[ "$(q -c "select count(*) from pg_proc where proname = 'enrollment_local_start'")" = 1 ] || fail "the old trigger is not back"
q -1 -f "$M" >/dev/null || fail "forward again"; [ "$(shape)" = "$new" ] || fail "forward again is not the same"
q -1 -f "$R" >/dev/null; [ "$(shape)" = "$old" ] || fail "back again is not the same"
q -1 -f "$M" >/dev/null; [ "$(rows)" = "$was" ] || fail "a row changed"
forward_later
echo "centre dates (0112): 9 days, 3 zones, no UTC day left, there and back twice"
