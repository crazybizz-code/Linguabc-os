-- Undo 0065. Nothing is stored; only the report function goes.
begin;
drop function public.group_economics(uuid, date, date);
commit;
