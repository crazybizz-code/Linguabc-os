-- 0063: the parent bot's payments section says what an invoice is for.
-- Open invoices also carry their plan (0050): kind, package or instalment
-- number, number of instalments and lessons in a package, so the bot can
-- write "Package 2 (12 lessons)" or "Course, payment 1 of 3" instead of a
-- month. Only the data grows; who may read it is unchanged (app.tg_guard).
--
-- Rollback: supabase/rollback/0063_tg_plan_labels.down.sql

create or replace function public.tg_child_payments(p_tg_user bigint, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'open', coalesce((
      select jsonb_agg(jsonb_build_object('period', b.period, 'amount', b.amount, 'paid', b.paid, 'balance', b.balance,
                                          'due', b.due_date, 'status', b.payment_status,
                                          'kind', b.kind, 'seq', b.seq, 'of_n', b.of_n, 'lessons', b.lessons) order by b.due_date)
      from public.invoice_balances b
      where b.student_id = p_student and b.payment_status in ('pending','partial','overdue')), '[]'),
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
