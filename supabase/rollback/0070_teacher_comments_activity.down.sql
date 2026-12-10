-- Undo 0070: back to 0069's tg_kind_wanted.
drop function if exists public.staff_activity(uuid, uuid, int);
drop function if exists public.add_student_comment(uuid, text);
drop table if exists public.student_comments;

create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released', 'weekly_report',
                    'homework_reviewed', 'announcement');
$$;
