-- What AI really used, by workflow: calls, retries, tokens, seconds, dollars.
-- Reads only. Run it in Supabase's SQL editor. No names, texts or recordings.
-- Change the first line for another period.
-- seconds: from the provider's audio tokens where it reports them; else from
-- the file's size at the recorder's 48 kbit/s, which is only an estimate.
with r0 as (
  select r.*, s.answers->>r.question_id as path, q.v->>'type' as qtype, q.v->>'task' as qtask, a.content->>'exam' as exam
    from public.ai_requests r
    left join public.assessment_jobs j on j.id = r.job_id
    left join public.submissions s on s.id = j.submission_id
    left join public.homework h on h.id = s.homework_id
    left join public.assignments a on a.id = h.assignment_id
    left join lateral (select x as v from jsonb_array_elements(a.content->'questions') x where x->>'id' = r.question_id limit 1) q on true
   where r.created_at >= now() - interval '30 days'
), r as (
  select r0.*, case r0.kind when 'generate' then 'homework generation' when 'extract' then 'file extraction' when 'audio' then 'voice (bytes, not tokens)'
      when 'speaking' then 'follow-up question' when 'calibration' then 'calibration and checks' when 'test' then 'library text'
      when 'assessment' then case when qtype = 'speak' then case when exam is null then 'spoken homework' else 'speaking test' end
                                  when qtype = 'open' then case when exam is null then 'written homework' else 'writing test' end else 'marking (older, not split)' end
      else r0.kind end as workflow,
    row_number() over (partition by job_id, question_id, model order by created_at, id) as nth,
    case when qtype = 'speak' then (select (o.metadata->>'size')::numeric * 8 / 48000 from storage.objects o where o.name = r0.path limit 1) end as seconds_by_size
  from r0
)
select workflow, coalesce(model, '(refused before it was sent)') as model, count(*) as calls,
  count(*) filter (where ok is false) as failed,
  count(*) filter (where job_id is not null and question_id is not null and nth > 1) as retries,
  count(distinct (job_id, question_id)) filter (where job_id is not null) as answers,
  round(avg(prompt_tokens) filter (where ok)) as tokens_in, round(avg(completion_tokens) filter (where ok)) as tokens_out,
  round(avg(reasoning_tokens) filter (where ok)) as of_which_reasoning,
  round(avg(coalesce(nullif(audio_tokens, 0) / 32.0, seconds_by_size)) filter (where ok), 1) as seconds,
  round(avg(extract(epoch from finished_at - created_at)) filter (where ok)::numeric, 1) as wait_seconds,
  round(avg(cost_usd) filter (where ok), 6) as usd_per_call, round(sum(cost_usd), 4) as usd_known,
  count(*) filter (where cost_status = 'unknown') as cost_unknown, round(coalesce(sum(reserved_usd) filter (where cost_status = 'unknown'), 0), 4) as usd_unknown_at_most
from r group by 1, 2 order by 1, 2;
