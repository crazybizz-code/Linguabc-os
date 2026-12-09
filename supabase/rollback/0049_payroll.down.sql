-- Undo 0049. Run in one transaction, as the database owner.
-- Pay rules, adjustments and payslips are lost: export them first. Salary
-- expenses already posted by approvals stay in expenses (void them there if needed).
begin;
drop trigger expenses_salary_guard on public.expenses;
drop function app.salary_expense_guard();
drop function public.set_payroll_enabled(uuid, boolean);
drop function public.approve_payroll(uuid, date);
drop function public.payroll_month(uuid, date);
drop function public.void_pay_adjustment(uuid, text);
drop function public.add_pay_adjustment(uuid, uuid, date, bigint, text);
drop function public.set_pay_rule(uuid, uuid, public.pay_rule_kind, date, bigint, bigint, numeric, public.student_count_mode, text, uuid);
drop function app.payroll_compute(uuid, date);
drop function app.payroll_approved_through(uuid);
drop function app.payroll_on(uuid);
drop function app.center_month(uuid);
drop function app.payroll_lock(uuid);
drop table public.payslips;
drop table public.payroll_months;
drop table public.pay_adjustments;
drop table public.pay_rules;
drop function app.is_my_membership(uuid);
drop function app.pay_adjustments_guard();
drop function app.payroll_never_edited();
drop type public.student_count_mode;
drop type public.pay_rule_kind;
alter table public.centers drop column payroll_enabled;
commit;
