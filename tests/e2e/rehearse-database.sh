#!/usr/bin/env bash
# The database half of the release, rehearsed with the release script itself on
# a throwaway local database in staging's shape: 0082 without 0029, 0030, 0033,
# with the data of that time's test suite. Every step forward; then every rollback, newest first,
# after each of which the schema must be exactly what it was before that step
# and no row of before may be missing; then forward again to the same schema.
#   su postgres -c "bash tests/e2e/rehearse-database.sh"     (several minutes: the script checks every file again at each step; supabase/ must be committed)
set -euo pipefail
cd "$(dirname "$0")/../.."; DB=jamy_rehearsal; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export REHEARSAL=local STAGING_DB_URL="postgresql:///$DB" BACKUP_VERIFIED="rehearsal, no real data" RELEASE_OUT="$T/out"
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$PWD"
STEPS="1 4 6 6b library integrity payroll recovery homework workflow materials ielts levels beta bands storage answers sets approval dates guard logins"
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
schema() { pg_dump -s -d "$DB" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
rows() { q -F' ' -c "$(q -c "select string_agg(format('select %L, count(*) from public.%I', tablename, tablename), ' union all ' order by tablename) from pg_tables where schemaname = 'public'")" | LC_ALL=C sort; }
no() { echo "FAIL: $1"; exit 1; }
[ -z "$(git status --porcelain -- supabase)" ] || no "supabase/ has uncommitted changes"

psql -X -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB" -c "create database $DB"
q -f supabase/tests/00_supabase_stub.sql >/dev/null
q -c "create schema if not exists supabase_migrations" -c "create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, statements text[])" >/dev/null
i=0; for f in supabase/migrations/*.sql; do n=$(basename "$f" .sql); [[ "${n%%_*}" > 0082 ]] && break; case "${n%%_*}" in 0029|0030|0033) continue;; esac
  q -1 -f "$f" >/dev/null 2>&1 || no "$n"; i=$((i + 1))
  { printf '\\set body `cat %s`\n' "$f"; echo "insert into supabase_migrations.schema_migrations values ('2026$(printf %010d $i)', '$n', array[:'body']);"; } | q -f - >/dev/null; done
# people, money, lessons, homework and AI results: what the test suite of 0082 leaves behind (a4b9e3d is the commit that brought 0083)
git show a4b9e3d^:supabase/tests/10_access_and_flows.sql | grep -v ON_ERROR_STOP > "$T/data.sql"
psql -X -q -v with_audio=false -d "$DB" -f "$T/data.sql" > "$T/log" 2>&1 || true   # its checks of 0033, which staging doesn't have, fail
[ "$(q -c "select (select count(*) from students) > 5 and (select count(*) from submissions) > 5 and (select count(*) from payments) > 2")" = t ] || { grep ERROR "$T/log" | head; no "the data"; }; echo "(errors while loading the data: $(grep -c ERROR "$T/log"))"
echo "staging's shape: $i migrations, $(q -c "select (select count(*) from students) || ' students, ' || (select count(*) from submissions) || ' answers, ' || (select count(*) from payments) || ' payments'")"
schema > "$T/s-0082"; rows > "$T/r-0082"; at() { q -c "select left(name, 4) from supabase_migrations.schema_migrations order by name collate \"C\" desc limit 1"; }
# 0097's way back leaves one thing off on purpose: links that show the administrator a student's password link (its header says why)
LEFT_OFF="< GRANT ALL ON FUNCTION public.start_password_reset(p_student uuid, p_checked_by text) TO authenticated;"
for s in $STEPS; do
  echo STAGING | bash scripts/staging-release.sh apply "$s" > "$T/log" 2>&1 || { tail -5 "$T/log"; no "step $s"; }
  a=$(at); schema > "$T/s-$a"; echo "forward: step $s, now at $a. $(grep 'no table lost' "$T/log")"
done
rows > "$T/r-top"
# student logins in use: 0115 goes back only when told that the centres know; 0114 never before it
q -c "insert into student_logins (center_id, student_id, membership_id, user_id, login, must_change) select s.center_id, s.id, m.id, m.user_id, 'jamy-234567', false from students s join memberships m on m.id = s.membership_id where m.user_id is not null order by s.id limit 1"
[ "$(q -c "select count(*) from student_logins")" = 1 ] || no "no login to try it with"
for n in 0114 0115; do if echo STAGING | bash scripts/staging-release.sh undo $n > "$T/log" 2>&1; then no "undo $n was accepted with a login in use"; fi; done; grep -q "nothing was changed" "$T/log" || no "another reason"
export LOGINS_KEPT=yes; echo "0115 with a login in use: refused until told so; 0114 not before it"
for n in $(ls supabase/migrations | sed 's/_.*//' | awk -v top="$(at)" '$1 > "0082" && $1 <= top' | sort -r); do
  echo STAGING | bash scripts/staging-release.sh undo "$n" > "$T/log" 2>&1 || { tail -5 "$T/log"; no "undo $n"; }
  a=$(at); same=""; if [ -e "$T/s-$a" ]; then schema > "$T/now"; diff "$T/s-$a" "$T/now" > "$T/d" || { [[ "$a" = 0095 || "$a" = 0096 ]] && [ "$(sed 1d "$T/d")" = "$LEFT_OFF" ]; } && same=", exactly the schema of $a" || { head -20 "$T/d"; no "after undoing $n the schema is not that of $a"; }; fi
  [[ "$a" != 0095 && "$a" != 0096 ]] || same="$same, except the password links, which stay off on purpose"
  echo "back: $n undone$same"
done
rows > "$T/r-back"; LC_ALL=C join "$T/r-0082" "$T/r-back" | awk '$2 != $3 {print; bad = 1} END {exit bad}' || no "rows are missing after the way back"
[ "$(wc -l < "$T/r-0082")" = "$(wc -l < "$T/r-back")" ] || no "tables are missing"; echo "all rows of 0082 are there"
for s in $STEPS; do echo STAGING | bash scripts/staging-release.sh apply "$s" > "$T/log" 2>&1 || { tail -5 "$T/log"; no "step $s, the second time"; }; done
schema > "$T/now"; diff "$T/s-$(at)" "$T/now" > "$T/d" || { head -20 "$T/d"; no "another schema the second time"; }
rows | diff "$T/r-top" - || no "other rows the second time"
echo "PASS: forward, back and forward again; at $(at)"; psql -X -q -d postgres -c "drop database $DB"
