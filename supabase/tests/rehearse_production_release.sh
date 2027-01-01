#!/usr/bin/env bash
# Rehearses scripts/production-release.sh on a local database in production's
# shape (0001-0077 without 0029, 0030, 0033, with the history and two centres
# with a year of work): every refusal, a stop in the middle, money that
# changes, all the way forward, all the way back, and forward again.
#   su postgres -c "bash supabase/tests/rehearse_production_release.sh"
set -euo pipefail
cd "$(dirname "$0")/.."; export DB=lt_prodrel OUT; OUT=$(mktemp -d)
fail() { echo "FAIL: $1"; [ -f "$OUT/log" ] && tail -8 "$OUT/log"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB" -c "create database $DB" >/dev/null
trap 'rm -rf "$OUT"; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB"' EXIT
q -1 -f tests/00_supabase_stub.sql >/dev/null 2>&1
q -c "create schema supabase_migrations" -c "create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text, rollback text[])"
i=0; for f in migrations/*.sql; do n=$(basename "$f" .sql); [[ "${n%%_*}" > 0077 || "${n%%_*}" =~ ^(0029|0030|0033)$ ]] && continue
  q -1 -f "$f" >/dev/null 2>"$OUT/log" || fail "$n"; i=$((i + 1)); { printf '\\set body `cat "%s"`\n' "$PWD/$f"; echo "insert into supabase_migrations.schema_migrations (version, name, statements) values ('$((20261120000000 + i))', '$n', array[:'body']);"; } | q -f -; done
q -v centres=2 -f tests/load/seed.sql >"$OUT/log" 2>&1 || fail "rows"
schema() { pg_dump -s -d "$DB" -n public -n app | grep -vE '^(--|\\)' | sed '/^$/d' | LC_ALL=C sort; }
schema > "$OUT/before"

export PRODUCTION_DB_URL="postgresql:///$DB" REHEARSAL=local RELEASE_OUT="$OUT/release" RELEASE_COMMIT=$(printf 'a%.0s' {1..40}) APPROVED=rehearsal BACKUP_VERIFIED="rehearsal $(printf 'b%.0s' {1..64})" SITE_CLOSED=yes
BACKUP_AT=$(date -u +%Y%m%dT%H%M%SZ); export BACKUP_AT; R="$PWD/../scripts/production-release.sh"
git() { case "$*" in *rev-parse*) echo "$RELEASE_COMMIT_IS";; *) ;; esac; }; export -f git; export RELEASE_COMMIT_IS=$RELEASE_COMMIT
yes_() { local w=$1; shift; echo "PRODUCTION $w" | bash "$R" "$@" >"$OUT/log" 2>&1; }
no=0; refuses() { local want=$1; shift; if "$@"; then fail "accepted: $*"; fi; grep -q "$want" "$OUT/log" || fail "another reason than '$want'"; no=$((no + 1)); }
e() { local w=$1; shift; env "$@" bash -c "echo 'PRODUCTION $w' | bash $R apply >$OUT/log 2>&1"; }
bash "$R" check >"$OUT/log" 2>&1 || fail check; grep -q "exactly our text" "$OUT/log" || fail check
refuses "STAGING" e 0115 PRODUCTION_DB_URL="postgresql://postgres.lgpxwpbaygwlaakajofb:x@h/postgres" REHEARSAL=
refuses "not production's" e 0115 PRODUCTION_DB_URL="postgresql://postgres.other:x@h/postgres" REHEARSAL=
refuses "RELEASE_COMMIT" e 0115 RELEASE_COMMIT=b2deff6
refuses "not the approved commit" e 0115 RELEASE_COMMIT_IS=other
refuses "APPROVED" e 0115 APPROVED=
refuses "BACKUP_VERIFIED" e 0115 BACKUP_VERIFIED=yes
refuses "not older than 6 hours" e 0115 BACKUP_AT=20261231T000000Z
refuses "not older than 6 hours" e 0115 BACKUP_AT=29990101T000000Z
refuses "close the site" e 0115 SITE_CLOSED=
refuses "nothing was changed" e STAGING
refuses "only the newest" yes_ 0077 undo 0077
echo "select 1;" > migrations/0113_student_logins.sql; trap 'rm -rf "$OUT" migrations/0113_student_logins.sql; psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB"' EXIT
refuses "0113 stays unused" yes_ 0115 apply; rm migrations/0113_student_logins.sql
refuses "production is at 0077" bash -c "bash $R after >$OUT/log 2>&1"
q -c "insert into supabase_migrations.schema_migrations (version, name, statements) values ('29990101000000', '0029_audio_segments', array['x'])"; refuses "not what was rehearsed" yes_ 0115 apply
q -c "delete from supabase_migrations.schema_migrations where name like '0029%'" -c "insert into supabase_migrations.schema_migrations (version, name, statements) values ('29990101000000', '0050_by_hand', array['x'])"; refuses "not in this checkout" yes_ 0115 apply
q -c "delete from supabase_migrations.schema_migrations where name = '0050_by_hand'"
# 0033 (Telegram on a timer) is a file here and expected on neither database: in the history, even with our own text, it stops everything
{ printf '\\set body `cat "%s"`\n' "$PWD/migrations/0033_telegram_dispatch.sql"; echo "insert into supabase_migrations.schema_migrations (version, name, statements) values ('29990101000000', '0033_telegram_dispatch', array[:'body']);"; } | q -f -
refuses "not what was rehearsed" yes_ 0115 apply; grep -q "0033_telegram_dispatch is there and should not be" "$OUT/log" || fail "the reason: 0033"
q -c "delete from supabase_migrations.schema_migrations where name like '0033%'"
was=$(q -c "update supabase_migrations.schema_migrations set statements = array['x'] where name like '0050%' returning name" -c "select 1"); refuses "not what was rehearsed" yes_ 0115 apply; was=${was%%$'\n'*}
{ printf '\\set body `cat "%s"`\n' "$PWD/migrations/$was.sql"; echo "update supabase_migrations.schema_migrations set statements = array[:'body'] where name = '$was';"; } | q -f -
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations")" = $i ] || fail "a refusal changed something"; schema | diff "$OUT/before" - >/dev/null || fail "a refusal changed the schema"
echo "$no refusals, nothing changed"

# a stop in the middle: something already has the name of 0095's table or function, so that file fails as a whole
t=$(grep -ohE '^create table (public|app)\.[a-z_]+' migrations/0094_*.sql | head -1 | awk '{print $3}'); q -c "create table $t (x int)"
if yes_ 0115 apply; then fail "went on over an error"; fi; grep -q "0094_library_import failed and was not applied" "$OUT/log" || fail "the stop"
[ "$(q -c "select max(left(name, 4)) from supabase_migrations.schema_migrations")" = 0092 ] || fail "the history after the stop"
q -c "drop table $t"; yes_ 0115 apply || fail "going on"; grep -q "unchanged" "$OUT/log" || fail "the numbers"; grep -q "applied 0115" "$OUT/log" || fail "0115"; ! grep -q "applied 0092" "$OUT/log" || fail "twice"
echo "stopped at 0094 as a whole, went on from there to 0115; people and money unchanged"
q -c "create schema if not exists vault" -c "create table if not exists vault.secrets (name text)" >/dev/null 2>&1
refuses "put these right" bash -c "bash $R after >$OUT/log 2>&1"; [ "$(grep -c '^STOP ' "$OUT/log")" = 2 ] && grep -q "STOP the marking queue" "$OUT/log" || fail "only the two Vault values are missing here"
q -c "insert into vault.secrets (name) values ('assessment_dispatch_secret'), ('assessment_dispatch_url')"; bash "$R" after >"$OUT/log" 2>&1 || fail after
q -c "update app.ai_total set speaking_on = true"; refuses "put these right" bash -c "bash $R after >$OUT/log 2>&1"; q -c "update app.ai_total set speaking_on = false"; q -c "grant execute on function public.login_attempt_start(text, text) to anon"; refuses "put these right" bash -c "bash $R after >$OUT/log 2>&1"; grep -q "STOP only the server may count" "$OUT/log" || fail "the login guard open to everybody"; q -c "revoke execute on function public.login_attempt_start(text, text) from anon"
echo "12 safety settings looked at; a wrong one stops"
schema > "$OUT/top"
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations where left(name, 4) in ('0029', '0030', '0033', '0093', '0113')")" = 0 ] || fail "a migration that stays out was applied"

# student logins in use: 0115 goes back only when told that the centres know; 0114 never before it
q -c "insert into public.student_logins (center_id, student_id, membership_id, user_id, login, must_change) select s.center_id, s.id, m.id, m.user_id, 'jamy-234567', false from public.students s join public.memberships m on m.id = s.membership_id where m.user_id is not null order by s.id limit 1"
[ "$(q -c "select count(*) from public.student_logins")" = 1 ] || fail "no login to try it with"
refuses "only the newest" yes_ 0114 undo 0114
refuses "the rollback of 0115 failed: nothing was changed" yes_ 0115 undo 0115; schema | diff "$OUT/top" - >/dev/null || fail "a refused rollback changed the schema"
LOGINS_KEPT=yes yes_ 0115 undo 0115 || fail "undo 0115 with logins in use"; yes_ 0115 apply || fail "0115 again"; schema | diff "$OUT/top" - >/dev/null || fail "another schema after 0115 again"
echo "0115 with logins in use: refused, then back as told, and forward again; 0114 not before it"

for n in $(ls migrations | sed 's/_.*//' | awk '$1 > "0077" && $1 != "0093"' | sort -r); do yes_ "$n" undo "$n" || fail "undo $n"; done
schema > "$OUT/after"; diff "$OUT/before" "$OUT/after" > "$OUT/log" || fail "the way back leaves another schema"
echo "all the way back: exactly the schema of before, people and money unchanged"
rm -rf "$RELEASE_OUT"; yes_ 0115 apply || fail "again"; schema | diff "$OUT/top" - > "$OUT/log" || fail "another schema the second time"
# money that changes while the release runs is noticed: the numbers of before are made to differ
psql -q -d postgres -c "set client_min_messages = warning"; yes_ 0115 undo 0115 || fail undo; q -c "update public.invoices set amount = amount + 1 where id = (select min(id::text)::uuid from public.invoices)"
if yes_ 0115 apply; then fail "changed money was not noticed"; fi; grep -q "money changed: .*invoices" "$OUT/log" || fail "the reason"; echo "changed money is noticed"
echo "PRODUCTION RELEASE REHEARSED"
