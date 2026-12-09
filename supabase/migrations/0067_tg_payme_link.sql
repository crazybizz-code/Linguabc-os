-- 0067: the parent bot's payments screen can offer a Payme link per open invoice.
-- Adds the invoice id, whether a Payme payment is already in progress, and the
-- centre's Payme cashier (only when switched on). Access is unchanged: tg_guard
-- still checks the Telegram user against the student.
create or replace function public.tg_child_payments(p_tg_user bigint, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'open', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'period', b.period, 'amount', b.amount, 'paid', b.paid, 'balance', b.balance,
                                          'due', b.due_date, 'status', b.payment_status,
                                          'kind', b.kind, 'seq', b.seq, 'of_n', b.of_n, 'lessons', b.lessons,
                                          -- a Payme payment started in the last 12 hours and not finished: no second link
                                          'pay_pending', exists (select 1 from public.payme_transactions t
                                                                 where t.invoice_id = b.id and t.state = 1
                                                                   and t.create_time > app.payme_ms() - 43200000)) order by b.due_date)
      from public.invoice_balances b
      where b.student_id = p_student and b.payment_status in ('pending','partial','overdue')), '[]'),
    -- the centre's Payme cashier, only when it is switched on (the cashier id is public: it is in every checkout link)
    'payme', (select jsonb_build_object('merchant_id', a.merchant_id, 'test_mode', a.test_mode)
              from public.payme_accounts a join public.students s on s.center_id = a.center_id
              where s.id = p_student and a.enabled),
    'due_total', (select coalesce(sum(b.balance), 0) from public.invoice_balances b
                  where b.student_id = p_student and b.payment_status in ('pending','partial','overdue')),
    'overdue_total', (select coalesce(sum(b.balance), 0) from public.invoice_balances b
                      where b.student_id = p_student and b.payment_status = 'overdue'),
    'next_due', (select min(b.due_date) from public.invoice_balances b
                 where b.student_id = p_student and b.payment_status in ('pending','partial')),
    'recent', coalesce((
      select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('at', p.paid_at, 'amount', p.amount, 'kind', p.kind, 'method', p.method, 'receipt', p.receipt_no) as x
        from public.payments p where p.student_id = p_student
        order by p.paid_at desc limit 5) t), '[]'));
end $$;
