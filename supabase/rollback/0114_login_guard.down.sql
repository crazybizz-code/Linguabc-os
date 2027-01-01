-- Way back from 0114. The app goes on without it: wrong passwords are then counted by Supabase Auth only, per address of our server.
drop function public.login_attempt_start(text, text);
drop function public.login_attempt_end(uuid, text);
drop table app.login_attempts;
