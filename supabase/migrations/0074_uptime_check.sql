-- Uptime check from the database side: pg_cron calls the app's /api/health
-- every 5 minutes through pg_net, and after two failures in a row sends one
-- Telegram message to the ops chat; one more when the site is back. Runs
-- inside Supabase, so it still works when Vercel is down.
--
-- Vault holds the settings (names below); with any of them missing the job
-- does nothing. pg_net is async: each run first reads the answer to the
-- previous run's request, then sends a new one.
--   ops_health_url     https://<app>/api/health
--   ops_telegram_token the bot token
--   ops_alert_chat     the chat id that gets the alerts

create table public.ops_uptime_state (
  id          boolean primary key default true check (id),
  request_id  bigint,
  fails       int not null default 0,
  alerted     boolean not null default false,
  checked_at  timestamptz
);
insert into public.ops_uptime_state (id) values (true);
alter table public.ops_uptime_state enable row level security;
revoke all on public.ops_uptime_state from anon, authenticated;

create function app.ops_uptime_tick() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_url text; v_token text; v_chat text;
  st public.ops_uptime_state;
  v_status int; v_err text; v_timed boolean; v_ok boolean; v_msg text := null;
begin
  begin
    execute $q$select max(decrypted_secret) filter (where name = 'ops_health_url'),
                      max(decrypted_secret) filter (where name = 'ops_telegram_token'),
                      max(decrypted_secret) filter (where name = 'ops_alert_chat')
               from vault.decrypted_secrets
               where name in ('ops_health_url', 'ops_telegram_token', 'ops_alert_chat')$q$
      into v_url, v_token, v_chat;
  exception when undefined_table or invalid_schema_name then
    return 'no vault';
  end;
  if v_url is null or v_token is null or v_chat is null or v_url !~ '^https://' or v_chat !~ '^-?\d{5,20}$' then
    return 'not configured';
  end if;

  select * into st from public.ops_uptime_state where id for update;

  -- the answer to the previous request (none yet if pg_net has not finished)
  if st.request_id is not null then
    begin
      execute 'select status_code, error_msg, timed_out from net._http_response where id = $1'
        into v_status, v_err, v_timed using st.request_id;
    exception when undefined_table or invalid_schema_name then
      return 'no pg_net';
    end;
    v_ok := v_status = 200 and v_err is null and not coalesce(v_timed, false);
    if v_status is null and v_err is null and v_timed is null then
      v_ok := null;   -- no answer recorded: count it as a failure only if it is old
      if st.checked_at < now() - interval '4 minutes' then v_ok := false; end if;
    end if;
    if v_ok then
      if st.alerted then
        v_msg := '✅ Jamy is back online (' || to_char(now() at time zone 'Asia/Tashkent', 'DD Mon HH24:MI') || ' Tashkent).';
      end if;
      update public.ops_uptime_state set fails = 0, alerted = false where id;
    elsif v_ok is not null then
      update public.ops_uptime_state set fails = fails + 1 where id returning * into st;
      if st.fails >= 2 and not st.alerted then
        v_msg := '🔴 Jamy is not answering: ' || v_url || ' failed ' || st.fails || ' checks in a row ('
                 || coalesce('HTTP ' || v_status, v_err, 'timeout') || '). '
                 || to_char(now() at time zone 'Asia/Tashkent', 'DD Mon HH24:MI') || ' Tashkent.';
        update public.ops_uptime_state set alerted = true where id;
      end if;
    end if;
  end if;

  if v_msg is not null then
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
      using 'https://api.telegram.org/bot' || v_token || '/sendMessage',
            jsonb_build_object('chat_id', v_chat, 'text', v_msg, 'disable_web_page_preview', true),
            '{"Content-Type": "application/json"}'::jsonb;
  end if;

  execute 'select net.http_get(url := $1, timeout_milliseconds := 15000)' into st.request_id using v_url;
  update public.ops_uptime_state set request_id = st.request_id, checked_at = now() where id;
  return coalesce(v_msg, 'checked');
end $$;
revoke execute on function app.ops_uptime_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('uptime-check', '*/5 * * * *', 'select app.ops_uptime_tick()');
  end if;
end $$;
