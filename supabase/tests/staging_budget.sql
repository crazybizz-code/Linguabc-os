-- Budget protection on STAGING, proved in the database itself (docs/STAGING-RELEASE-PLAN.md, A8).
-- Everything happens in one transaction that is ROLLED BACK: nothing stays, nothing is sent, nothing is paid.
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_budget.sql
-- It needs migrations 0090-0092 and one centre of tests/e2e/staging-qa.mjs. Ends with "BUDGET PROTECTION PASSED".
\set QUIET on
\pset tuples_only on
begin;
set local lock_timeout = '5s';
create function pg_temp.must(p boolean, what text) returns void language plpgsql as $$ begin if p is not true then raise exception 'FAILED: %', what; end if; raise notice 'PASS  %', what; end $$;
create function pg_temp.refused(q text, like_this text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm !~* like_this then raise exception 'FAILED: %: refused, but with: %', what, sqlerrm; end if;
    raise notice 'PASS  %', what; return;
  end;
  raise exception 'FAILED: % was allowed', what;
end $$;
select pg_temp.must((select cap_usd = 30 and period = 'total' and not library_on and not speaking_on and not followups_on from app.ai_total), 'the limit is $30 in all; library, AI speaking marks and follow-ups are off');
select c.id as ca, m.user_id as mentor from public.centers c join public.memberships m on m.center_id = c.id and m.role = 'mentor' and m.status = 'active' where c.name like 'QA staging % A' order by c.created_at desc limit 1 \gset
insert into public.center_ai_limits (center_id, features, monthly_budget_usd, assessments_per_day, assessments_per_month) values (:'ca', '{generate}', 5, 10, 100) on conflict (center_id) do update set assessments_per_day = 10, assessments_per_month = 100, features = excluded.features, monthly_budget_usd = 5, no_budget_cap = false, valid_until = null, plan_code = null;
select set_config('request.jwt.claims', json_build_object('sub', :'mentor', 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', :'mentor', true) \g /dev/null
select pg_temp.must(public.claim_ai_request(:'ca', 'generate', 'x/y', 100, 4000, true) > 0, 'with a plan a request is reserved');
select pg_temp.refused(format('select public.claim_ai_request(%L, ''extract'', ''x/y'', 100, 4000, true)', :'ca'), 'not in your centre', 'a feature outside the plan');
update app.ai_total set cap_usd = app.ai_total_spent() + 0.000001 where id;
select pg_temp.refused(format('select public.claim_ai_request(%L, ''generate'', ''x/y'', 100, 4000, true)', :'ca'), 'overall AI limit', 'anything over the overall limit, whatever the plan says');
update app.ai_total set cap_usd = 1000 where id;
update public.center_ai_limits set monthly_budget_usd = 0.01 where center_id = :'ca';
select pg_temp.refused(format('select public.claim_ai_request(%L, ''generate'', ''x/y'', 100, 4000, true)', :'ca'), 'budget|limit', 'anything over the centre''s own budget');
rollback;
select case when cap_usd = 30 then 'BUDGET PROTECTION PASSED; everything was rolled back' else 'CHECK app.ai_total' end from app.ai_total;
