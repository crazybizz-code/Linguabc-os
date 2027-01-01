#!/usr/bin/env bash
# A complete backup of PRODUCTION or STAGING: database, stored files, Vault's
# values and the list of scheduled jobs, in ONE ENCRYPTED file; then restored
# on this computer and compared. The project is only read.
#
#   read -rs BACKUP_DB_URL; export BACKUP_DB_URL            Supabase, Connect, Session pooler
#   read -rs SUPABASE_SECRET_KEY; export SUPABASE_SECRET_KEY    the same project's; needed for the files
#   read -rs BACKUP_PASSPHRASE; export BACKUP_PASSPHRASE    20 characters or more; without it nobody can open the backup
#   scripts/full-backup.sh make production /safe/folder      (or: staging)
#   scripts/full-backup.sh verify /safe/folder/<file>.enc    on a second computer: needs only the passphrase
#
# Both end with "== VERIFIED" and the file's SHA-256, which has to be the same
# on both computers. The restore goes into a local Supabase database
# (`npx supabase start`, Docker), into a new database that is dropped again;
# RESTORE_SERVER names another one on this computer.
# The file holds personal data and secrets: never in the repository, a chat or
# a cloud session. pg_dump 17+, openssl, tar, Node 22.
set -euo pipefail
die() { echo "STOP: $*" >&2; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; HERE="$ROOT/scripts"
STAGING=lgpxwpbaygwlaakajofb; PRODUCTION=qycffcuuavtlojkxrkiz
SERVER="${RESTORE_SERVER:-postgresql://supabase_admin:postgres@127.0.0.1:54322}"; [[ "$SERVER" =~ @(127\.0\.0\.1|localhost):[0-9]+$ ]] || die "restore on this computer only"
[ "$(pg_dump --version | grep -oE '[0-9]+' | head -1)" -ge 17 ] || die "pg_dump 17 or newer is needed"
[ "${#BACKUP_PASSPHRASE}" -ge 20 ] 2>/dev/null || die "set BACKUP_PASSPHRASE, 20 characters or more"
export BACKUP_PASSPHRASE
umask 077; W="$(mktemp -d)"; DB="restore_check_$(date -u +%Y%m%d%H%M%S)_$$"; made=
trap 'rm -rf "$W"; [ -z "$made" ] || psql "$SERVER/postgres" -X -q -c "set client_min_messages = error" -c "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
SCHEMAS=(public app auth storage supabase_migrations)
sha() { python3 -I -c 'import sys,hashlib
h = hashlib.sha256()
with open(sys.argv[1], "rb") as f:
  for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
print(h.hexdigest())' "$1"; }
crypt() { openssl enc "$1" -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -pass env:BACKUP_PASSPHRASE; }
# every table: name, rows, and a checksum of what is in them, whatever the order
sums() { local list; list=$(psql "$1" -X -qtA -v ON_ERROR_STOP=1 -c "select string_agg(format('select %L, count(*), coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from %I.%I t', schemaname || '.' || tablename, schemaname, tablename), ' union all ' order by schemaname, tablename) from pg_tables where schemaname in ('public', 'app', 'auth', 'storage', 'supabase_migrations')")
  [ -n "$list" ] || die "no tables could be read"
  { echo "set timezone = 'UTC'; set extra_float_digits = 1; begin isolation level repeatable read read only;"; echo "$list;"; echo "commit;"; } | psql "$1" -X -qtA -F' ' -v ON_ERROR_STOP=1 -f - | LC_ALL=C sort; }

# opens <file.enc>, restores it, compares database, files and Vault with what was written down when it was made
verify() { local f=$1 x="$W/open" wrong moved t; mkdir "$x"
  crypt -d < "$f" 2>/dev/null | tar -xf - -C "$x" 2>/dev/null || die "the file cannot be opened: wrong passphrase, or it is damaged"
  [ -s "$x/about" ] && [ -s "$x/database.dump" ] && [ -s "$x/rows" ] || die "the backup is not complete"
  (cd "$x" && LC_ALL=C; while read -r want name; do [ "$(sha "$name")" = "$want" ] || die "damaged: $name"; done < contents)
  psql "$SERVER/postgres" -X -q -v ON_ERROR_STOP=1 -c "create database $DB"; made=1
  psql "$SERVER/$DB" -X -q -v ON_ERROR_STOP=1 -c 'drop schema public; create schema extensions; grant usage on schema extensions to public' -c 'create extension btree_gist schema extensions; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions'
  pg_restore -d "$SERVER/$DB" --no-owner --exit-on-error "$x/database.dump" || die "the backup could NOT be restored"
  sums "$SERVER/$DB" > "$W/restored"
  moved=$(cat "$x/moved"); wrong=$(LC_ALL=C comm -3 "$x/rows" "$W/restored" | tr -d '\t' | cut -d' ' -f1 | sort -u)
  for t in $wrong; do [[ " $moved " == *" $t "* ]] || die "the restored copy differs in $t"; done
  # every file the database knows is there, with its size
  psql "$SERVER/$DB" -X -qtA -v ON_ERROR_STOP=1 -c "select count(*) from storage.objects" > "$W/n"
  [ "$(cat "$W/n")" = "$(grep -c . "$x/files.list" || true)" ] || [[ " $moved " == *" storage.objects "* ]] || die "the database knows $(cat "$W/n") files, the backup has $(grep -c . "$x/files.list" || true)"
  cat "$x/about"; for t in centers memberships students submissions invoices payments ai_requests; do grep "^public\.$t " "$W/restored" | cut -d' ' -f1,2 || true; done
  [ -z "$moved" ] || echo "changed while it was read: $moved"
  echo "$(wc -l < "$W/restored" | tr -d ' ') tables restored and equal, $(grep -c . "$x/files.list" || true) files, $(grep -c . "$x/jobs" || true) scheduled jobs, $(grep -c . "$x/vault" || true) Vault values"
  echo "sha256 $(sha "$f")"; echo "== VERIFIED"; }

case "${1:-}" in
  verify) [ -s "${2:-}" ] || die "give the .enc file"; verify "$2" ;;
  make)
    WHAT="${2:-}"; TO="${3:-}"; URL="${BACKUP_DB_URL:-}"; [ -n "$URL" ] || die "set BACKUP_DB_URL first"
    case "$WHAT" in production) REF=$PRODUCTION; NOT=$STAGING;; staging) REF=$STAGING; NOT=$PRODUCTION;;
      local) [ "${REHEARSAL:-}" = local ] && [[ "$URL" =~ @127\.0\.0\.1:[0-9]+/ ]] || die "local is for rehearsals"; REF=; NOT=;; *) die "make production|staging <folder>";; esac
    if [ -n "$REF" ]; then [[ "$URL" == *"$REF"* && "$URL" != *"$NOT"* ]] || die "this address is not ${WHAT}'s"; API="https://$REF.supabase.co"; else API="${LOCAL_API:-http://127.0.0.1:54321}"; fi
    [ -d "$TO" ] || die "give an existing folder for the backup"; TO="$(cd "$TO" && pwd)"; case "$TO/" in "$ROOT"/*) die "not inside the repository";; esac
    [ -n "${SUPABASE_SECRET_KEY:-}" ] || die "set SUPABASE_SECRET_KEY: the stored files need it"
    if [ "$WHAT" = production ]; then printf 'This reads all of PRODUCTION. Type PRODUCTION to go on: '; read -r w; [ "$w" = PRODUCTION ] || die "nothing was read"; fi
    AT="$(date -u +%Y%m%dT%H%M%SZ)"; B="$W/b"; mkdir -p "$B/files"; FILE="$TO/$WHAT-$AT.enc"
    # only reading, whatever the login could do (pg_dump and sums() say the same themselves)
    p() { psql "$URL" -X -qtA -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" "$@"; }
    sums "$URL" > "$W/before"
    pg_dump "$URL" -Fc --no-owner "${SCHEMAS[@]/#/--schema=}" -f "$B/database.dump"; [ -s "$B/database.dump" ] || die "the backup is empty"
    p -c "select json_build_object('name', name, 'description', description, 'value', decrypted_secret) from vault.decrypted_secrets order by name" > "$B/vault"
    p -c "select json_build_object('name', jobname, 'schedule', schedule, 'command', command, 'active', active) from cron.job order by jobname" > "$B/jobs"
    p -c "select json_build_object('bucket', bucket_id, 'name', name, 'size', metadata->>'size', 'etag', metadata->>'eTag') from storage.objects order by bucket_id, name" > "$B/files.list"
    API="$API" node "$HERE/full-backup-files.mjs" "$B/files.list" "$B/files" || die "not every stored file could be read"
    sums "$URL" > "$W/after"
    cp "$W/after" "$B/rows"; LC_ALL=C comm -13 "$W/before" "$W/after" | cut -d' ' -f1 | tr '\n' ' ' | sed 's/ $//' > "$B/moved"
    echo "$WHAT, $AT, last migration $(p -c "select coalesce(max(left(name, 4)), 'none') from supabase_migrations.schema_migrations")" > "$B/about"
    (cd "$B" && find . -type f ! -name contents | LC_ALL=C sort | while read -r n; do echo "$(sha "$n") $n"; done) > "$W/contents"; mv "$W/contents" "$B/contents"
    tar -cf - -C "$B" . | crypt -e > "$FILE"; rm -rf "$B"
    echo "backup: $FILE ($(du -h "$FILE" | cut -f1))"; verify "$FILE"
    echo "now the same file on the second computer: scripts/full-backup.sh verify <file>" ;;
  *) die "make production|staging <folder>, or verify <file>" ;;
esac
