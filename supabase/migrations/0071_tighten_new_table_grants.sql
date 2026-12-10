-- 0069 and 0070 granted select to authenticated but left Supabase's default
-- table rights in place (anon and authenticated could insert/update/delete,
-- anon could select). RLS already blocked all of it: both tables have a
-- select policy only, for authenticated. Match the older tables: writes go
-- through send_announcement / add_student_comment only.

revoke all on public.announcements, public.student_comments from anon, authenticated;
grant select on public.announcements, public.student_comments to authenticated;
