-- 0066: parents pay invoices online through Payme.
--
-- Each centre connects its OWN Payme cashier: money goes straight from the
-- parent's card to the centre. LinguABC never holds it.
--
--   payme_accounts      one row per centre: cashier id, the key (encrypted by
--                       the app with PAYMENT_KEYS_SECRET before it gets here;
--                       nobody can read it back), test or live, fiscal codes.
--                       No policies: only the functions below and the
--                       service role touch it.
--   payme_transactions  Payme's transactions, one per Payme id per centre.
--                       Admins can read them; nobody can write them directly.
--
-- Payme calls /api/payme/<centre id> (Merchant API, JSON-RPC). The route
-- checks the key and hands the call to payme_rpc (service role only), which
-- does everything inside one database transaction:
--   * the account field is invoice_id; a parent pays exactly what is left on
--     one open invoice, never part of it and never more;
--   * one pending Payme transaction per invoice; pending ones expire after
--     12 hours (cancelled with reason 4, as Payme requires);
--   * PerformTransaction writes the payment through record_payment, with the
--     Payme id as provider_txn_id, so receipts, the append-only ledger and
--     retries work as for desk payments. If the invoice can no longer take
--     the money (paid at the desk meanwhile, voided), it answers -31008 and
--     Payme returns the money to the card;
--   * CancelTransaction after a payment writes a refund row (never an edit);
--   * repeated calls give the same answer as the first.
-- With fiscal codes set, CheckPerformTransaction sends the receipt items
-- (ИКПУ, package code, VAT) so Payme can issue the fiscal receipt. A centre
-- cannot go live without them.
--
-- Rollback: supabase/rollback/0066_payme.down.sql

create table public.payme_accounts (
  center_id    uuid primary key references public.centers(id) on delete cascade,
  merchant_id  text not null check (merchant_id ~ '^[0-9a-f]{24}$'),
  key_cipher   text not null check (key_cipher ~ '^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  test_mode    boolean not null default true,
  enabled      boolean not null default false,
  ikpu         text check (ikpu ~ '^[0-9]{17}$'),
  package_code text check (package_code ~ '^[0-9]{1,20}$'),
  vat_percent  smallint not null default 0 check (vat_percent in (0, 12)),
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  foreign key (updated_by, center_id) references public.memberships(id, center_id),
  check (not enabled or test_mode or (ikpu is not null and package_code is not null))
);
alter table public.payme_accounts enable row level security;
revoke all on public.payme_accounts from anon, authenticated;

create table public.payme_transactions (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null references public.centers(id) on delete cascade,
  payme_id     text not null check (length(payme_id) between 1 and 64),
  invoice_id   uuid not null,
  student_id   uuid not null,
  amount       bigint not null check (amount > 0),   -- whole UZS; Payme sends tiyin
  payme_time   bigint not null,                      -- Payme's own time, ms
  create_time  bigint not null,
  perform_time bigint,
  cancel_time  bigint,
  state        smallint not null default 1 check (state in (1, 2, -1, -2)),
  reason       smallint,
  payment_id   uuid,
  refund_id    uuid,
  test         boolean not null,
  unique (id, center_id),
  unique (center_id, payme_id),
  foreign key (invoice_id, center_id) references public.invoices(id, center_id),
  foreign key (student_id, center_id) references public.students(id, center_id),
  foreign key (payment_id) references public.payments(id),
  foreign key (refund_id) references public.payments(id)
);
create index payme_transactions_invoice_idx on public.payme_transactions (invoice_id, state);
create index payme_transactions_time_idx on public.payme_transactions (center_id, payme_time);
alter table public.payme_transactions enable row level security;
create policy payme_transactions_select on public.payme_transactions for select to authenticated using (app.is_admin(center_id));
revoke all on public.payme_transactions from anon, authenticated;
grant select on public.payme_transactions to authenticated;

-- ------------------------------------------------------------- helpers
create function app.payme_ms(p_at timestamptz default clock_timestamp())
returns bigint language sql stable set search_path = '' as $$
  select floor(extract(epoch from p_at) * 1000)::bigint;
$$;

create function app.payme_err(p_code int, p_en text, p_ru text, p_uz text, p_data text default null)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('error', jsonb_strip_nulls(jsonb_build_object(
    'code', p_code, 'message', jsonb_build_object('en', p_en, 'ru', p_ru, 'uz', p_uz), 'data', p_data)));
$$;

-- Pending transactions older than 12 hours are cancelled with reason 4.
create function app.payme_expire(p_invoice uuid)
returns void language sql set search_path = '' as $$
  update public.payme_transactions set state = -1, reason = 4, cancel_time = app.payme_ms()
  where invoice_id = p_invoice and state = 1 and app.payme_ms() - create_time > 43200000;
$$;

-- Can this invoice take this payment? Returns an error, or {ok, invoice...}.
create function app.payme_check_account(p_center uuid, p_account jsonb, p_amount numeric)
returns jsonb language plpgsql set search_path = '' as $$
declare v_id uuid; v_b record; v_group text;
begin
  if not exists (select 1 from public.payme_accounts where center_id = p_center and enabled) then
    return app.payme_err(-31050, 'This centre does not take Payme payments', 'Центр не принимает оплату через Payme', 'Markaz Payme orqali to''lov qabul qilmaydi', 'invoice_id');
  end if;
  begin
    v_id := (p_account->>'invoice_id')::uuid;
  exception when others then
    v_id := null;
  end;
  if v_id is null then
    return app.payme_err(-31050, 'Invoice not found', 'Счёт не найден', 'Hisob topilmadi', 'invoice_id');
  end if;
  select b.id, b.student_id, b.enrollment_id, b.period, b.balance, b.payment_status, i.status, i.kind, i.seq
    into v_b
    from public.invoice_balances b join public.invoices i on i.id = b.id
   where b.id = v_id and b.center_id = p_center;
  if v_b.id is null then
    return app.payme_err(-31050, 'Invoice not found', 'Счёт не найден', 'Hisob topilmadi', 'invoice_id');
  end if;
  if v_b.status <> 'open' then
    return app.payme_err(-31051, 'This invoice was cancelled', 'Счёт отменён', 'Hisob bekor qilingan', 'invoice_id');
  end if;
  if v_b.balance <= 0 then
    return app.payme_err(-31052, 'This invoice is already paid', 'Счёт уже оплачен', 'Hisob allaqachon to''langan', 'invoice_id');
  end if;
  if p_amount is null or p_amount <> trunc(p_amount) or p_amount <= 0 or mod(p_amount, 100) <> 0 or p_amount / 100 <> v_b.balance then
    return app.payme_err(-31001, 'Wrong amount', 'Неверная сумма', 'Noto''g''ri summa');
  end if;
  perform app.payme_expire(v_id);
  select g.name into v_group from public.enrollments e join public.groups g on g.id = e.group_id where e.id = v_b.enrollment_id;
  return jsonb_build_object('ok', true, 'invoice_id', v_id, 'student_id', v_b.student_id, 'balance', v_b.balance,
    'title', left(concat_ws(' · ', 'Ta''lim xizmati', v_group, to_char(v_b.period, 'YYYY-MM')), 128));
end $$;

-- ------------------------------------------------------------- Payme calls
create function public.payme_rpc(p_center uuid, p_method text, p_params jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cfg public.payme_accounts; v_chk jsonb; t public.payme_transactions; v_now bigint;
  v_pay uuid; v_refunded bigint; v_seq bigint; v_receipt text; v_ref uuid; v_back bigint;
begin
  if not app.is_service() then perform app.forbid(); end if;
  select * into v_cfg from public.payme_accounts where center_id = p_center;
  if v_cfg.center_id is null then
    return app.payme_err(-32504, 'Not allowed', 'Недостаточно привилегий', 'Ruxsat yo''q');
  end if;
  p_params := coalesce(p_params, '{}');
  v_now := app.payme_ms();

  if p_method = 'CheckPerformTransaction' then
    if jsonb_typeof(p_params->'amount') <> 'number' or jsonb_typeof(p_params->'account') <> 'object' then
      return app.payme_err(-32600, 'Bad request', 'Неверный запрос', 'Noto''g''ri so''rov');
    end if;
    v_chk := app.payme_check_account(p_center, p_params->'account', (p_params->>'amount')::numeric);
    if v_chk ? 'error' then return v_chk; end if;
    if exists (select 1 from public.payme_transactions where invoice_id = (v_chk->>'invoice_id')::uuid and state = 1) then
      return app.payme_err(-31053, 'A payment for this invoice is already in progress', 'Оплата этого счёта уже выполняется',
                           'Bu hisob bo''yicha to''lov allaqachon bajarilmoqda', 'invoice_id');
    end if;
    return jsonb_build_object('result', jsonb_build_object('allow', true) ||
      case when v_cfg.ikpu is not null and v_cfg.package_code is not null then jsonb_build_object('detail', jsonb_build_object(
        'receipt_type', 0,
        'items', jsonb_build_array(jsonb_build_object(
          'title', v_chk->>'title', 'price', (p_params->>'amount')::numeric, 'count', 1,
          'code', v_cfg.ikpu, 'package_code', v_cfg.package_code, 'vat_percent', v_cfg.vat_percent))))
      else '{}'::jsonb end);

  elsif p_method = 'CreateTransaction' then
    if jsonb_typeof(p_params->'id') <> 'string' or jsonb_typeof(p_params->'time') <> 'number'
       or jsonb_typeof(p_params->'amount') <> 'number' or jsonb_typeof(p_params->'account') <> 'object' then
      return app.payme_err(-32600, 'Bad request', 'Неверный запрос', 'Noto''g''ri so''rov');
    end if;
    select * into t from public.payme_transactions where center_id = p_center and payme_id = p_params->>'id' for update;
    if t.id is not null then
      if t.state <> 1 then
        return app.payme_err(-31008, 'Cannot perform this operation', 'Невозможно выполнить операцию', 'Amalni bajarib bo''lmaydi');
      end if;
      if v_now - t.create_time > 43200000 then
        update public.payme_transactions set state = -1, reason = 4, cancel_time = v_now where id = t.id;
        return app.payme_err(-31008, 'The transaction timed out', 'Время транзакции истекло', 'Tranzaksiya vaqti tugadi');
      end if;
      return jsonb_build_object('result', jsonb_build_object('create_time', t.create_time, 'transaction', t.id::text, 'state', 1));
    end if;
    v_chk := app.payme_check_account(p_center, p_params->'account', (p_params->>'amount')::numeric);
    if v_chk ? 'error' then return v_chk; end if;
    perform 1 from public.invoices where id = (v_chk->>'invoice_id')::uuid for update;  -- one at a time per invoice
    if exists (select 1 from public.payme_transactions where invoice_id = (v_chk->>'invoice_id')::uuid and state = 1) then
      return app.payme_err(-31008, 'A payment for this invoice is already in progress', 'Оплата этого счёта уже выполняется',
                           'Bu hisob bo''yicha to''lov allaqachon bajarilmoqda');
    end if;
    insert into public.payme_transactions (center_id, payme_id, invoice_id, student_id, amount, payme_time, create_time, test)
    values (p_center, p_params->>'id', (v_chk->>'invoice_id')::uuid, (v_chk->>'student_id')::uuid,
            (v_chk->>'balance')::bigint, (p_params->>'time')::bigint, v_now, v_cfg.test_mode)
    returning * into t;
    return jsonb_build_object('result', jsonb_build_object('create_time', t.create_time, 'transaction', t.id::text, 'state', 1));

  elsif p_method = 'PerformTransaction' then
    select * into t from public.payme_transactions where center_id = p_center and payme_id = p_params->>'id' for update;
    if t.id is null then
      return app.payme_err(-31003, 'Transaction not found', 'Транзакция не найдена', 'Tranzaksiya topilmadi');
    end if;
    if t.state = 2 then
      return jsonb_build_object('result', jsonb_build_object('transaction', t.id::text, 'perform_time', t.perform_time, 'state', 2));
    end if;
    if t.state <> 1 then
      return app.payme_err(-31008, 'Cannot perform this operation', 'Невозможно выполнить операцию', 'Amalni bajarib bo''lmaydi');
    end if;
    if v_now - t.create_time > 43200000 then
      update public.payme_transactions set state = -1, reason = 4, cancel_time = v_now where id = t.id;
      return app.payme_err(-31008, 'The transaction timed out', 'Время транзакции истекло', 'Tranzaksiya vaqti tugadi');
    end if;
    begin
      select r.payment_id into v_pay
        from public.record_payment(t.invoice_id, t.amount, 'payme', 'Paid online through Payme', t.payme_id) r;
    exception when others then
      -- paid at the desk meanwhile, voided, or more than is left: Payme returns the money
      return app.payme_err(-31008, 'This invoice can no longer take the payment', 'Счёт больше не может принять оплату',
                           'Hisob endi to''lovni qabul qila olmaydi');
    end;
    update public.payme_transactions set state = 2, perform_time = v_now, payment_id = v_pay where id = t.id;
    return jsonb_build_object('result', jsonb_build_object('transaction', t.id::text, 'perform_time', v_now, 'state', 2));

  elsif p_method = 'CancelTransaction' then
    if jsonb_typeof(p_params->'reason') <> 'number' then
      return app.payme_err(-32600, 'Bad request', 'Неверный запрос', 'Noto''g''ri so''rov');
    end if;
    select * into t from public.payme_transactions where center_id = p_center and payme_id = p_params->>'id' for update;
    if t.id is null then
      return app.payme_err(-31003, 'Transaction not found', 'Транзакция не найдена', 'Tranzaksiya topilmadi');
    end if;
    if t.state = 1 then
      update public.payme_transactions set state = -1, reason = (p_params->>'reason')::smallint, cancel_time = v_now
       where id = t.id returning * into t;
    elsif t.state = 2 then
      -- the money goes back to the card: a refund row on the ledger, never an edit
      select coalesce(sum(amount), 0) into v_refunded from public.payments where refund_of = t.payment_id;
      v_back := t.amount - v_refunded;
      if v_back > 0 then
        update public.centers set receipt_seq = receipt_seq + 1 where id = t.center_id returning receipt_seq into v_seq;
        v_receipt := 'RF-' || lpad(v_seq::text, 6, '0');
        insert into public.payments (center_id, student_id, invoice_id, kind, amount, method, receipt_no, refund_of, note)
        values (t.center_id, t.student_id, t.invoice_id, 'refund', v_back, 'payme', v_receipt, t.payment_id,
                'Payme cancelled the payment (reason ' || (p_params->>'reason') || ')')
        returning id into v_ref;
        perform app.add_activity(t.center_id, t.student_id, 'payment', 'Refund issued',
                                 v_back || ' UZS · payme · ' || v_receipt, null, v_ref);
      end if;
      update public.payme_transactions set state = -2, reason = (p_params->>'reason')::smallint, cancel_time = v_now, refund_id = v_ref
       where id = t.id returning * into t;
    end if;
    return jsonb_build_object('result', jsonb_build_object('transaction', t.id::text, 'cancel_time', t.cancel_time, 'state', t.state));

  elsif p_method = 'CheckTransaction' then
    select * into t from public.payme_transactions where center_id = p_center and payme_id = p_params->>'id';
    if t.id is null then
      return app.payme_err(-31003, 'Transaction not found', 'Транзакция не найдена', 'Tranzaksiya topilmadi');
    end if;
    return jsonb_build_object('result', jsonb_build_object(
      'create_time', t.create_time, 'perform_time', coalesce(t.perform_time, 0), 'cancel_time', coalesce(t.cancel_time, 0),
      'transaction', t.id::text, 'state', t.state, 'reason', t.reason));

  elsif p_method = 'GetStatement' then
    if jsonb_typeof(p_params->'from') <> 'number' or jsonb_typeof(p_params->'to') <> 'number' then
      return app.payme_err(-32600, 'Bad request', 'Неверный запрос', 'Noto''g''ri so''rov');
    end if;
    return jsonb_build_object('result', jsonb_build_object('transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.payme_id, 'time', x.payme_time, 'amount', x.amount * 100, 'account', jsonb_build_object('invoice_id', x.invoice_id),
        'create_time', x.create_time, 'perform_time', coalesce(x.perform_time, 0), 'cancel_time', coalesce(x.cancel_time, 0),
        'transaction', x.id::text, 'state', x.state, 'reason', x.reason) order by x.payme_time)
      from public.payme_transactions x
      where x.center_id = p_center and x.payme_time between (p_params->>'from')::bigint and (p_params->>'to')::bigint), '[]'::jsonb)));

  else
    return app.payme_err(-32601, 'Method not found', 'Метод не найден', 'Metod topilmadi', p_method);
  end if;
end $$;

-- The route checks Payme's key itself; it needs the encrypted key and mode.
create function public.payme_route_config(p_center uuid)
returns table (key_cipher text, test_mode boolean) language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_service() then perform app.forbid(); end if;
  return query select a.key_cipher, a.test_mode from public.payme_accounts a where a.center_id = p_center;
end $$;

-- Payme's ChangePassword: the route encrypts the new key and stores it here.
create function public.payme_change_key(p_center uuid, p_key_cipher text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_service() then perform app.forbid(); end if;
  update public.payme_accounts set key_cipher = p_key_cipher, updated_at = now(), updated_by = null where center_id = p_center;
end $$;

-- ------------------------------------------------------------- owner
create function public.payme_settings(p_center uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.payme_accounts;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  select * into a from public.payme_accounts where center_id = p_center;
  if a.center_id is null then return null; end if;
  return jsonb_build_object('merchant_id', a.merchant_id, 'test_mode', a.test_mode, 'enabled', a.enabled,
    'ikpu', a.ikpu, 'package_code', a.package_code, 'vat_percent', a.vat_percent, 'updated_at', a.updated_at);
end $$;

-- p_key_cipher null keeps the stored key. Changing the cashier or switching
-- between test and live needs the matching key, so the key is then required.
create function public.set_payme_settings(p_center uuid, p_merchant_id text, p_key_cipher text, p_test_mode boolean,
                                          p_ikpu text default null, p_package_code text default null, p_vat_percent smallint default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.payme_accounts; v_by uuid;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_merchant_id is null or p_merchant_id !~ '^[0-9a-f]{24}$' then raise exception 'the Payme cashier id is 24 letters and digits'; end if;
  if p_ikpu is not null and p_ikpu !~ '^[0-9]{17}$' then raise exception 'the IKPU code is 17 digits'; end if;
  if p_package_code is not null and p_package_code !~ '^[0-9]{1,20}$' then raise exception 'the package code is digits only'; end if;
  if coalesce(p_vat_percent, 0) not in (0, 12) then raise exception 'VAT is 0 or 12 percent'; end if;
  select * into a from public.payme_accounts where center_id = p_center for update;
  if p_key_cipher is null and (a.center_id is null or a.merchant_id <> p_merchant_id or a.test_mode <> coalesce(p_test_mode, true)) then
    raise exception 'enter the Payme key';
  end if;
  v_by := app.my_staff_membership(p_center);
  if a.center_id is null then
    insert into public.payme_accounts (center_id, merchant_id, key_cipher, test_mode, ikpu, package_code, vat_percent, updated_by)
    values (p_center, p_merchant_id, p_key_cipher, coalesce(p_test_mode, true), p_ikpu, p_package_code, coalesce(p_vat_percent, 0), v_by);
  else
    if a.enabled and not coalesce(p_test_mode, true) and (p_ikpu is null or p_package_code is null) then
      raise exception 'live payments need the IKPU and package codes';
    end if;
    update public.payme_accounts set merchant_id = p_merchant_id, key_cipher = coalesce(p_key_cipher, key_cipher),
           test_mode = coalesce(p_test_mode, true), ikpu = p_ikpu, package_code = p_package_code,
           vat_percent = coalesce(p_vat_percent, 0), updated_by = v_by, updated_at = now()
     where center_id = p_center;
  end if;
end $$;

create function public.set_payme_enabled(p_center uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.payme_accounts;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  select * into a from public.payme_accounts where center_id = p_center for update;
  if a.center_id is null then raise exception 'connect Payme first'; end if;
  if p_on and not a.test_mode and (a.ikpu is null or a.package_code is null) then
    raise exception 'live payments need the IKPU and package codes';
  end if;
  update public.payme_accounts set enabled = coalesce(p_on, false), updated_by = app.my_staff_membership(p_center), updated_at = now()
   where center_id = p_center;
end $$;

-- ------------------------------------------------------------- families
-- What the Pay button needs: the cashier, the amount left, test or live.
-- Only someone who may see this student's money, only for an open invoice
-- with something left, and only while no other Payme payment is pending.
create function public.payme_invoice_link(p_invoice uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_b record; a public.payme_accounts;
begin
  select b.id, b.center_id, b.student_id, b.balance, i.status into v_b
    from public.invoice_balances b join public.invoices i on i.id = b.id where b.id = p_invoice;
  if v_b.id is null or not app.can_see_finance(v_b.student_id) then perform app.forbid(); end if;
  select * into a from public.payme_accounts where center_id = v_b.center_id;
  if a.center_id is null or not a.enabled or v_b.status <> 'open' or v_b.balance <= 0 then return null; end if;
  perform app.payme_expire(p_invoice);
  if exists (select 1 from public.payme_transactions where invoice_id = p_invoice and state = 1) then
    return jsonb_build_object('pending', true);
  end if;
  return jsonb_build_object('merchant_id', a.merchant_id, 'amount', v_b.balance, 'test_mode', a.test_mode);
end $$;

-- Is Payme on for this centre? (to show the button at all)
create function public.payme_enabled(p_center uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member(p_center) and exists (select 1 from public.payme_accounts where center_id = p_center and enabled);
$$;

revoke execute on function app.payme_ms(timestamptz), app.payme_err(int, text, text, text, text), app.payme_expire(uuid),
  app.payme_check_account(uuid, jsonb, numeric) from public, anon, authenticated;
revoke execute on function public.payme_rpc(uuid, text, jsonb), public.payme_route_config(uuid), public.payme_change_key(uuid, text),
  public.payme_settings(uuid), public.set_payme_settings(uuid, text, text, boolean, text, text, smallint),
  public.set_payme_enabled(uuid, boolean), public.payme_invoice_link(uuid), public.payme_enabled(uuid) from public, anon;
revoke execute on function public.payme_rpc(uuid, text, jsonb), public.payme_route_config(uuid), public.payme_change_key(uuid, text)
  from authenticated;
grant execute on function public.payme_rpc(uuid, text, jsonb), public.payme_route_config(uuid), public.payme_change_key(uuid, text)
  to service_role;
grant execute on function public.payme_settings(uuid), public.set_payme_settings(uuid, text, text, boolean, text, text, smallint),
  public.set_payme_enabled(uuid, boolean), public.payme_invoice_link(uuid), public.payme_enabled(uuid) to authenticated;
