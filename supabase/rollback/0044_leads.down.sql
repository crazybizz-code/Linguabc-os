-- Undo 0044. Run in one transaction, as the database owner.
-- Loses every lead, its history and the conversion report. Students created
-- from leads stay. Export first if needed:
--   select * from public.leads;  select * from public.lead_events;
begin;
drop view public.lead_losses, public.lead_conversion;
drop trigger leads_follow_students on public.students;
drop function app.leads_follow_students(), public.convert_lead(uuid, uuid, bigint, numeric, smallint, text, date), public.book_trial(uuid, uuid),
  public.add_lead_note(uuid, text, date), public.move_lead(uuid, public.lead_stage, text, public.lead_lost_reason, date),
  public.create_lead(uuid, text, text, public.lead_source, text, text, uuid, uuid, text, date, text, boolean),
  app.lead_for_update(uuid), app.lead_event(public.leads, text, public.lead_stage, text, public.lead_lost_reason);
drop table public.lead_events;
drop function app.lead_events_append_only();
drop table public.leads;
drop type public.lead_lost_reason, public.lead_stage, public.lead_source;
commit;
