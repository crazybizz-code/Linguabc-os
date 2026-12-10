-- Rollback for 0059_ai_feedback.sql. Removes the usage rows of feedback drafts.
begin;
delete from public.ai_requests where kind = 'feedback';
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check check (kind in ('generate', 'extract', 'audio', 'test'));
commit;
