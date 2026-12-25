-- Undoes 0089. Leads that came through the link stay; their test results are
-- lost as columns, and the 'form' and 'test' history lines become notes.
drop function public.lead_form_finish(uuid, jsonb), public.lead_form_submit(text, text, text, text, text, text),
  public.lead_form_open(text), public.save_lead_form(uuid, boolean, boolean);
drop table app.lead_form_entries, app.placement_questions, public.lead_forms;
alter table public.lead_events disable trigger lead_events_no_update;
update public.lead_events set kind = 'note' where kind in ('form', 'test');
alter table public.lead_events enable trigger lead_events_no_update;
alter table public.lead_events drop constraint lead_events_kind_check;
alter table public.lead_events add constraint lead_events_kind_check
  check (kind in ('created', 'stage', 'note', 'trial', 'converted'));
alter table public.leads drop constraint leads_test_check, drop column test_correct, drop column test_total, drop column test_level;
