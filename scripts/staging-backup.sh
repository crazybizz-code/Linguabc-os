#!/usr/bin/env bash
# Step A0 of docs/STAGING-RELEASE-PLAN.md: a backup of STAGING, restored
# somewhere else and compared row by row. Staging is only read.
#
#   export STAGING_DB_URL='postgresql://...'     Supabase, Connect, Session pooler
#   scripts/staging-backup.sh /safe/folder       outside the repository: the file holds personal data
#
# The other place is a local Supabase database (`npx supabase start`, Docker);
# RESTORE_SERVER for another one on this computer. A new database is made there.
# Not in the file: the contents of recordings (Storage) and Vault's secrets.
# pg_dump has to be version 17 or newer, like staging.
set -euo pipefail
die() { echo "STOP: $*" >&2; exit 1; }
TO="${1:-}"; [ -d "$TO" ] || die "give an existing folder for the backup"; TO="$(cd "$TO" && pwd)"
case "$TO/" in "$(cd "$(dirname "$0")/.." && pwd)"/*) die "not inside the repository";; esac
case "${STAGING_DB_URL:-}" in "") die "set STAGING_DB_URL first";; *qycffcuuavtlojkxrkiz*) die "this is PRODUCTION's address";; *lgpxwpbaygwlaakajofb*) ;;
  *) [ "${REHEARSAL:-}" = local ] && [[ "$STAGING_DB_URL" =~ @127\.0\.0\.1:[0-9]+/ ]] || die "this is not staging's address";; esac
SERVER="${RESTORE_SERVER:-postgresql://supabase_admin:postgres@127.0.0.1:54322}"; [[ "$SERVER" =~ @(127\.0\.0\.1|localhost):[0-9]+$ ]] || die "restore on this computer only"
[ "$(pg_dump --version | grep -oE '[0-9]+' | head -1)" -ge 17 ] || die "pg_dump 17 or newer is needed"
AT="$(date -u +%Y%m%dT%H%M%SZ)"; FILE="$TO/staging-$AT.dump"; DB="restore_check_$(date -u +%Y%m%d%H%M%S)"; umask 077; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
SCHEMAS=(public app auth storage supabase_migrations)
# every table: name, rows, and a checksum of what is in them, whatever the order
sums() { local list; list=$(psql "$1" -X -qtA -v ON_ERROR_STOP=1 -c "select string_agg(format('select %L, count(*), coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from %I.%I t', schemaname || '.' || tablename, schemaname, tablename), ' union all ' order by 1) from pg_tables where schemaname in ('public','app','auth','storage','supabase_migrations')")
  { echo "set timezone = 'UTC'; set extra_float_digits = 1; begin isolation level repeatable read read only;"; echo "$list;"; echo "commit;"; } | psql "$1" -X -qtA -F' ' -v ON_ERROR_STOP=1 -f - | LC_ALL=C sort; }

sums "$STAGING_DB_URL" > "$W/before"
pg_dump "$STAGING_DB_URL" -Fc --no-owner "${SCHEMAS[@]/#/--schema=}" -f "$FILE"; [ -s "$FILE" ] || die "the backup is empty"
sums "$STAGING_DB_URL" > "$W/after"
echo "backup: $FILE ($(du -h "$FILE" | cut -f1)), sha256 $(python3 -I -c 'import sys,hashlib; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$FILE")"

psql "$SERVER/postgres" -X -q -v ON_ERROR_STOP=1 -c "create database $DB"
psql "$SERVER/$DB" -X -q -v ON_ERROR_STOP=1 -c 'drop schema public; create schema extensions; grant usage on schema extensions to public' -c 'create extension btree_gist schema extensions; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions' 
pg_restore -d "$SERVER/$DB" --no-owner --exit-on-error "$FILE" || die "the backup could NOT be restored ($DB)"
sums "$SERVER/$DB" > "$W/restored"

# tables that changed while the backup was made (jobs run every minute) are named, not hidden
moved=$(LC_ALL=C comm -13 "$W/before" "$W/after" | cut -d' ' -f1 | tr '\n' ' '); wrong=$(LC_ALL=C comm -3 "$W/after" "$W/restored" | tr -d '\t' | cut -d' ' -f1 | sort -u | tr '\n' ' ')
[ -z "$moved" ] || echo "changed while it was read: $moved"
for t in $wrong; do [[ " $moved " == *" $t "* ]] || die "the restored copy differs in: $wrong"; done
for t in centers memberships students submissions invoices payments ai_requests assessment_jobs; do grep "^public\.$t " "$W/restored" | cut -d' ' -f1,2; done
echo "RESTORED AND COMPARED: $(wc -l < "$W/restored" | tr -d ' ') tables, every row equal, in $DB"
echo "now: export BACKUP_VERIFIED='your name, $AT'"
