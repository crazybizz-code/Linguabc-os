-- Undo 0047. Run as the database owner.
-- The Groups page on the old code reads attendance records directly, so it keeps working.
drop view if exists public.group_attendance;
