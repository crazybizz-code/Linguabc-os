#!/usr/bin/env bash
# 0080: racing requests, the release list, upgrade with work in the queue,
# and the rollback. Runs after 10_access_and_flows.sql on the same database.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-linguabc_test}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }

# 78e. Six clicks at the same moment: one job, one 'queued', the rest 'running'.
SUB=$(q "select submission_id from assessment_jobs j join submissions s on s.id = j.submission_id
         join homework h on h.id = s.homework_id join assignments a on a.id = h.assignment_id where a.title = 'Pinned essays' limit 1")
[ -n "$SUB" ] || fail "no submission from section 78"
q "update assessment_jobs set status = 'cancelled', finished_at = now() where submission_id = '$SUB' and status in ('pending', 'processing');
   delete from assessment_job_items i using assessment_jobs j where j.id = i.job_id and j.submission_id = '$SUB'" >/dev/null
SEEN=$(q "select coalesce((select '''' || id || '''' from submission_assessments where submission_id = '$SUB' and source = 'ai' order by version desc limit 1), 'null')")
before=$(q "select count(*) from assessment_jobs where submission_id = '$SUB'")
ask() {
  psql -qtA -v ON_ERROR_STOP=1 -d "$DB" <<SQL
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.2) \g /dev/null
select request_assessment('$SUB', $SEEN)->>'state';
SQL
}
for i in 1 2 3 4 5 6; do ask > "$OUT/ask$i" 2>&1 & done; wait
[ "$(cat "$OUT"/ask* | grep -c '^queued$')" = 1 ] && [ "$(cat "$OUT"/ask* | grep -c '^running$')" = 5 ] || { cat "$OUT"/ask*; fail "racing requests"; }
[ "$(( $(q "select count(*) from assessment_jobs where submission_id = '$SUB'") - before ))" = 1 ] || fail "more than one job"
echo "78e. six racing requests: one job"

# 78f. The app and the database list the same releases, and agree on the current one.
if command -v node >/dev/null; then
  app=$(cd .. && node --no-warnings -e "import('./src/lib/assessment/release.ts').then(async (r) => { const { ENGINES } = await import('./src/lib/assessment/engines.ts');
    for (const e of ENGINES) { const x = r.RELEASES.find((y) => y.prompt === e.version); console.log([x.prompt, x.rubrics, x.scoring, x.prompt === r.PROMPT_VERSION ? 't' : 'f'].join('|')); } })")
  [ "$app" = "$(q "select version, rubric_set, scoring_policy, is_current from assessment_engines order by created_at, version")" ] || fail "releases differ: app has $app"
  echo "78f. the app has every release the database pins jobs to"
fi

# 78g. Rollback restores the 0079 schema; upgrading with work in the queue.
R=${DB}_rb80
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
{ cat tests/00_supabase_stub.sql; } | psql -q -1 -v ON_ERROR_STOP=1 -d "$R" >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 80 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0080_assessment_versions_and_requests
# a queue in every state, from before pinning (no foreign keys: only the queue matters here)
rq() { psql -qtA -v ON_ERROR_STOP=1 -d "$R" -c "$1"; }
rq "set session_replication_role = replica;
  insert into assessment_jobs (id, center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at, finished_at)
  select ('80000000-0000-0000-0000-00000000000' || n)::uuid, gen_random_uuid(), gen_random_uuid(), 'h', s::assessment_job_status, 1,
         case when s = 'processing' then gen_random_uuid() end, case when s = 'processing' then now() + interval '3 minutes' end, now(),
         case when s in ('completed', 'failed') then now() end
  from unnest(array['pending', 'processing', 'completed', 'failed']) with ordinality as x(s, n);
  insert into assessment_job_items (job_id, center_id, question_id, attempt, item)
  select id, center_id, 'q1', 1, '{\"band\": 6}' from assessment_jobs where status <> 'completed'" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0080 does not apply"; }
got=$(rq "select string_agg(right(id::text, 1) || status || attempts || coalesce(engine_version, '-') || (lease_token is null)
          || (select count(*) from assessment_job_items i where i.job_id = j.id), ' ' order by id) from assessment_jobs j")
want="1pending1assess-2026-12.2true0 2pending0assess-2026-12.2true0 3completed1-true0 4failed1-true1"
[ "$got" = "$want" ] || fail "upgrade with a live queue: $got"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0079 schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0080 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "78g. upgrade with work in the queue; rollback restores the 0079 schema exactly; re-apply works"
