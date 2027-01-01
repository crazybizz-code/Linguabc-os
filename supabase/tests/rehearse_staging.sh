#!/usr/bin/env bash
# Rehearses scripts/staging-release.sh on a local database in staging's shape
# (0001-0082 without 0029, 0030, 0033, with the history table), as a user that
# is no superuser, forward and back, with everything it has to refuse. Then
# supabase/queries/ai-usage.sql on rows whose answers are known.
#   su postgres -c "bash supabase/tests/rehearse_staging.sh"
set -euo pipefail
cd "$(dirname "$0")/.."; export DB=lt_staging OUT; OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; [ -f "$OUT/log" ] && tail -15 "$OUT/log"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB" -c "create database $DB" >/dev/null
q -1 -f tests/00_supabase_stub.sql >/dev/null 2>&1; q -c "create schema supabase_migrations" -c "create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text, rollback text[])"
i=0; for f in migrations/*.sql; do n=$(basename "$f" .sql); [[ "${n%%_*}" > 0082 || "${n%%_*}" =~ ^(0029|0030|0033)$ ]] && continue
  q -1 -f "$f" >/dev/null 2>"$OUT/log" || fail "$n"; i=$((i + 1)); { printf '\\set body `cat "%s"`\n' "$PWD/$f"; echo "insert into supabase_migrations.schema_migrations (version, name, statements) values ('$((20261220000000 + i))', '$n', array[:'body']);"; } | q -f -; done
# rows from before the release: the older ones must all survive
q -c "set session_replication_role = replica" -c "insert into centers (id, name, slug) values ('00000000-0000-0000-0000-00000000c001', 'Old', 'old')" -c "insert into ai_requests (center_id, kind, model, prompt_tokens, completion_tokens, reasoning_tokens, audio_tokens, cost_usd, ok, cost_status, finished_at) values ('00000000-0000-0000-0000-00000000c001', 'generate', 'm/draft', 600, 900, 300, 0, 0.004, true, 'provider', now())"
schema() { pg_dump -s -d "$DB" -n public -n app | grep -vE '^(--|\\)' | sed '/^$/d' | LC_ALL=C sort; }
schema > "$OUT/before"

export STAGING_DB_URL="postgresql:///$DB" REHEARSAL=local RELEASE_OUT="$OUT/release"
R=../scripts/staging-release.sh
# the working tree may be in the middle of a change here; on staging it may not
git() { :; }; export -f git
run() { bash "$R" "$@" >"$OUT/log" 2>&1; }
yes_() { echo STAGING | BACKUP_VERIFIED="rehearsal" bash "$R" "$@" >"$OUT/log" 2>&1; }
refuses() { local want=$1; shift; if "$@"; then fail "accepted: $*"; fi; grep -q "$want" "$OUT/log" || fail "another reason than '$want'"; }
run check || fail "check"; grep -q "exactly our text" "$OUT/log" || fail "check"
refuses "PRODUCTION" env STAGING_DB_URL="postgresql://postgres.qycffcuuavtlojkxrkiz:x@h/postgres" REHEARSAL= bash -c "bash $R check >$OUT/log 2>&1"
refuses "not staging's" env STAGING_DB_URL="postgresql://postgres.other:x@h/postgres" REHEARSAL= bash -c "bash $R check >$OUT/log 2>&1"
refuses "backup has to be" run apply 1
refuses "nothing was changed" env BACKUP_VERIFIED=x bash -c "echo no | bash $R apply 1 >$OUT/log 2>&1"
refuses "starts at 0087" yes_ apply 4
refuses "starts at 0092" yes_ apply library
refuses "starts at 0094" yes_ apply integrity
refuses "starts at 0095" yes_ apply payroll
refuses "starts at 0096" yes_ apply recovery
refuses "starts at 0105" yes_ apply answers
refuses "starts at 0108" yes_ apply sets
refuses "starts at 0110" yes_ apply approval
refuses "starts at 0111" yes_ apply dates
refuses "starts at 0112" yes_ apply guard
refuses "starts at 0114" yes_ apply logins
refuses "only the newest" yes_ undo 0082
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations")" = 79 ] || fail "a refusal changed something"
for s in 1 4 6 6b; do yes_ apply $s || fail "apply $s"; grep -q "no table lost a row" "$OUT/log" || fail "rows $s"; run check || fail "check after $s"; done
[ "$(q -c "select count(*) || ' ' || max(left(name, 4)) from supabase_migrations.schema_migrations")" = "89 0092" ] || fail "history"
# the library import and the CRM rules, each approved on its own, after the ten; back again before the rest
yes_ apply library || fail "apply library"; run check || fail "check after library"
yes_ apply integrity || fail "apply integrity"; grep -q "no table lost a row" "$OUT/log" || fail "rows integrity"; run check || fail "check after integrity"
q -f queries/crm-integrity.sql >/dev/null || fail "crm-integrity.sql"
yes_ apply payroll || fail "apply payroll"; grep -q "no table lost a row" "$OUT/log" || fail "rows payroll"; run check || fail "check after payroll"
q -f queries/late-lessons.sql >/dev/null || fail "late-lessons.sql"; yes_ apply recovery || fail "apply recovery"; grep -q "no table lost a row" "$OUT/log" || fail "rows recovery"; run check || fail "check after recovery"
yes_ undo 0097 || fail "undo 0097"; yes_ undo 0096 || fail "undo 0096"; yes_ undo 0095 || fail "undo 0095"; yes_ undo 0094 || fail "undo 0094"

# the usage report, on a copy where rows need only the columns it reads
U=${DB}_usage; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $U" -c "create database $U template $DB" >/dev/null
u() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$U" "$@"; }
u -c "do \$\$ declare c record; begin for c in select attrelid::regclass t, attname from pg_attribute where attrelid in ('assignments'::regclass, 'homework'::regclass, 'submissions'::regclass, 'assessment_jobs'::regclass) and attnum > 0 and attnotnull and not attisdropped and attname <> 'id' loop execute format('alter table %s alter %I drop not null', c.t, c.attname); end loop; end \$\$"
u -c "set session_replication_role = replica" -c "alter table storage.objects add column if not exists metadata jsonb" -c "insert into storage.objects (name, metadata) values ('p/s1.webm', '{\"size\": 360000}')" \
  -c "insert into assignments (id, center_id, title, skill, source, content) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000c001', 'T', 'speaking', 'upload', '{\"questions\":[{\"id\":\"w\",\"type\":\"open\"},{\"id\":\"s\",\"type\":\"speak\"}]}')" \
  -c "insert into homework (id, center_id, assignment_id, group_id) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000a1', gen_random_uuid())" \
  -c "insert into submissions (id, center_id, homework_id, student_id, answers) values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000b1', gen_random_uuid(), '{\"w\":\"text\",\"s\":\"p/s1.webm\"}')" \
  -c "insert into assessment_jobs (id, center_id, submission_id, engine_version, input_hash) select '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d1', version, 'x' from assessment_engines limit 1" \
  -c "insert into ai_requests (center_id, kind, model, job_id, question_id, prompt_tokens, completion_tokens, reasoning_tokens, audio_tokens, cost_usd, reserved_usd, ok, cost_status, finished_at) select '00000000-0000-0000-0000-00000000c001', 'assessment', m, '00000000-0000-0000-0000-0000000000e1', k, p, 500, 100, a, c, 0.05, o, st, now() from (values ('m/write','w',2000,0,null::numeric,false,'unknown'), ('m/write','w',2000,0,0.01,true,'provider'), ('m/hear','s',600,0,0.006,true,'provider'), ('m/judge','s',1500,0,0.007,true,'provider')) v(m,k,p,a,c,o,st)"
u -f queries/ai-usage.sql > "$OUT/log" 2>&1 || fail "ai-usage.sql"
has() { grep -qF "$1" "$OUT/log" || fail "ai-usage.sql: no line $1"; }
has 'homework generation|m/draft|1|0|0|'; has 'written homework|m/write|2|1|1|1|2000|500|100||'; has '|0.010000|0.0100|1|0.0500'; has 'spoken homework|m/hear|1|0|0|1|600|500|100|60.0|'; has 'spoken homework|m/judge|'
psql -q -d postgres -c "drop database $U"

for n in 0092 0091 0090 0089 0088 0087 0086 0085 0084 0083; do yes_ undo $n || fail "undo $n"; done
schema > "$OUT/after"; diff "$OUT/before" "$OUT/after" > "$OUT/log" || fail "the way back leaves another schema"
[ "$(q -c "select count(*) from ai_requests")" = 1 ] || fail "a row was lost"
# broken off in the middle of step 1: it goes on where it stopped
yes_ apply 1 || fail "again"; yes_ undo 0087 || fail "undo"; yes_ undo 0086 || fail "undo"; yes_ apply 1 || fail "goes on"; grep -q "applied 0086" "$OUT/log" && ! grep -q "applied 0085" "$OUT/log" || fail "goes on with 0086"
q -c "update supabase_migrations.schema_migrations set statements = array['x'] where name like '0050%'"; refuses "not what was rehearsed" yes_ apply 4
psql -q -d postgres -c "drop database $DB"
echo "STAGING RELEASE REHEARSED: 10 migrations forward and back, every refusal, the usage report"
