-- 0059: AI drafts of writing feedback count against the centre's AI limits.
--
-- In the homework review dialog a teacher can ask the AI for a band estimate
-- and a feedback draft on written answers. Nothing is stored from the AI: the
-- teacher edits the draft and saves the review as before, so students only
-- ever see what a teacher saved. Each draft is one 'feedback' row in
-- ai_requests and counts toward the existing 20/hour and 200/day limits.
--
-- Rollback: supabase/rollback/0059_ai_feedback.down.sql

alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('generate', 'extract', 'audio', 'test', 'feedback'));
