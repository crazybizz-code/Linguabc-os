-- Undo 0087. Refuses while a demo workspace exists: without is_demo it would
-- look like a real centre and could no longer be deleted. Delete demos on
-- /platform/centres first. Subscriptions and their payments are deleted
-- (audit_log keeps a copy of every row); AI plans stay as they are.
do $$ begin
  if exists (select 1 from public.centers where is_demo) then
    raise exception 'delete the demo workspaces first (/platform/centres)';
  end if;
end $$;

create function app.p7_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0087 down: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;
do $p$ begin
  perform app.p7_patch('app.tg_queue_notification()', $o$
  if exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;   -- 0087$o$, '');
  perform app.p7_patch('public.issue_telegram_link(uuid)', $o$
  if exists (select 1 from public.centers where id = g.center_id and is_demo) then
    raise exception 'A demo workspace does not send Telegram messages.' using hint = 'subscription';
  end if;$o$, '');
  perform app.p7_patch('app.ai_limits(uuid)', $o$ or exists (select 1 from public.centers dc where dc.id = p_center and dc.is_demo)$o$, '');
  perform app.p7_patch('public.platform_ai_usage(date, date)', $o$ where not c.is_demo) x$o$, ') x');
  perform app.p7_patch('app.block_mutation()', $o$
  if tg_op = 'DELETE' and tg_table_name = 'payments' then
    if app.demo_wiping(old.center_id) then return old; end if;   -- 0087
  end if;$o$, '');
  perform app.p7_patch('app.expenses_guard()', $o$if tg_op = 'DELETE' and app.demo_wiping(old.center_id) then return old; end if;   -- 0087
  $o$, '');
end $p$;
drop function app.p7_patch(regprocedure, text, text);

drop function public.platform_delete_demo(uuid);
drop function public.platform_reset_demo(uuid);
drop function public.platform_create_demo(text);
drop function app.demo_fill(uuid, uuid);
drop function app.demo_wipe(uuid);
drop function app.demo_wiping(uuid);
drop trigger centers_is_demo_fixed on public.centers;
drop function app.is_demo_fixed();
drop function public.dismiss_onboarding(uuid);
drop function public.onboarding_status(uuid);
drop function public.platform_centers();
drop function public.subscription_view(uuid);
drop function public.platform_correct_subscription_payment(uuid, text);
drop function public.platform_record_subscription_payment(uuid, bigint, int, date, text);
drop function public.platform_remove_subscription(uuid);
drop function public.platform_set_subscription(uuid, text, boolean, date, date, text);
drop function public.platform_save_plan(text, text, bigint, int, text, boolean);
drop trigger memberships_subscription on public.memberships;
drop trigger groups_subscription on public.groups;
drop trigger students_subscription on public.students;
drop function app.subscription_guard();
drop function app.subscription_ai(uuid);
drop function app.subscription_center(uuid);
drop function app.subscription_state(uuid);
drop table public.subscription_payments;
drop table public.center_subscriptions;
drop table public.subscription_plans;
alter table public.centers drop column onboarding_dismissed_at, drop column is_demo;
