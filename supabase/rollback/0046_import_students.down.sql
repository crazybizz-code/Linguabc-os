-- Undo 0046. Run in one transaction, as the database owner.
-- Students already imported stay; only the import function goes.
begin;
drop function public.import_students(uuid, jsonb, text);
drop index public.students_phone_digits_idx;
commit;
