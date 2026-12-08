-- Undo 0053. Discounts already applied stay on the enrolments; only the presets go.
begin;
drop function public.student_siblings(uuid);
drop function public.save_discount_rule(uuid, text, numeric, public.fee_change_reason, uuid, boolean);
drop table public.discount_rules;
commit;
