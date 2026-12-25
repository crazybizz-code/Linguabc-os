-- Undo 0086 (chat). Deletes every conversation; the texts of deleted
-- messages stay in audit_log.
drop function public.chat_set_announcements(uuid, boolean);
drop function public.chat_delete(uuid);
drop function public.chat_mark_read(uuid, bigint);
drop function public.chat_send(uuid, text);
drop function public.chat_open(uuid, bigint, int);
drop function public.chat_unread();
drop function public.chat_list(text);
drop trigger groups_chat_thread on public.groups;
drop trigger students_chat_thread on public.students;
drop table public.chat_reads;
drop table public.chat_messages;
drop table public.chat_threads;
drop function app.chat_can_post(uuid);
drop function app.my_chat_threads();
drop function app.chat_messages_guard();
drop function app.chat_thread_for_new();
-- notices of a page that no longer exists
delete from public.notifications where data->>'kind' = 'chat';
