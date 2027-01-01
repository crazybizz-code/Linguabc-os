#!/usr/bin/env bash
# The release of PRODUCTION's database: 0078 to 0115, without 0093 and 0113
# (docs/MIGRATION-NUMBERS.md), each file
# in one transaction with its line in the history (docs/RELEASE-PRODUCTION.md).
#
#   read -rs PRODUCTION_DB_URL; export PRODUCTION_DB_URL
#   scripts/production-release.sh check        reads only: history, texts, numbers, running jobs
#   scripts/production-release.sh apply        all that is missing, oldest first; goes on where it stopped
#   scripts/production-release.sh after        reads only: the safety settings after the release
#   scripts/production-release.sh undo 0115    one rollback, newest first
#
# apply and undo need, and write down:
#   RELEASE_COMMIT   the full commit that was approved; this checkout has to be exactly it
#   APPROVED         who approved it in writing, and when
#   BACKUP_VERIFIED  who checked the backup, when, and its SHA-256 (64 characters), not older than 6 hours: BACKUP_AT=20270102T180000Z
#   SITE_CLOSED=yes  nobody can work in the app
# and ask for the words PRODUCTION <last migration>. It stops at the first error,
# when a table has fewer rows, or when a student, price, invoice or payment changed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; M="$ROOT/supabase/migrations"
PRODUCTION=qycffcuuavtlojkxrkiz; STAGING=lgpxwpbaygwlaakajofb; START=0077; TOP=0115; NOT_THERE=' 0029 0030 0033 0093 0113 '
MONEY="students enrollments invoices payments invoice_credits expenses memberships"
die() { echo "STOP: $*" >&2; exit 1; }
! ls "$M"/0113_*.sql >/dev/null 2>&1 || die "0113 stays unused: student logins are 0115 (docs/MIGRATION-NUMBERS.md)"
URL="${PRODUCTION_DB_URL:-}"; [ -n "$URL" ] || die "set PRODUCTION_DB_URL first"
case "$URL" in *"$STAGING"*) die "this is STAGING's address";; esac
if [ "${REHEARSAL:-}" = local ]; then [[ "$URL" =~ ^postgresql:///[a-z_]+$ ]] || die "REHEARSAL=local takes only postgresql:///name"
else case "$URL" in *"$PRODUCTION"*) ;; *) die "this is not production's address";; esac; fi
OUT="${RELEASE_OUT:-$ROOT/release-out}"; umask 077; mkdir -p "$OUT"
q() { psql "$URL" -X -qtA -v ON_ERROR_STOP=1 "$@"; }
r() { q -c "set default_transaction_read_only = on" "$@"; }
last() { r -c "select left(name, 4) from supabase_migrations.schema_migrations order by name collate \"C\" desc limit 1"; }
counts() { local s; s=$(r -c "select string_agg(format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename), ' union all ') from pg_tables where schemaname in ('public', 'auth')"); r -F' ' -c "$s" | LC_ALL=C sort; }
fewer() { LC_ALL=C join -a1 "$1" "$2" | awk 'NF < 3 || $3 < $2 {print "  " $1 ": " $2 " -> " $3; bad = 1} END {exit bad}'; }
# a checksum of the people and the money, over the columns they had before the release (kept in $OUT/columns)
money() { local t c; for t in $MONEY; do
    c=$(awk -v t="$t" '$1 == t {$1 = ""; print}' "$OUT/columns"); [ -n "$c" ] || die "no columns written down for $t"
    r -F' ' -c "set timezone = 'UTC'" -c "select '$t', count(*), coalesce(sum(hashtextextended(x::text, 0)::numeric), 0) from (select $c from public.$t) x"; done; }
columns() { local t; for t in $MONEY; do echo "$t $(r -c "select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute where attrelid = 'public.$t'::regclass and attnum > 0 and not attisdropped")"; done; }

check() {
  local bad=0 at n f want have sums; at=$(last); [ -n "$at" ] || die "no history on production"
  echo "production stands at $at"; [[ ! "$at" < "$START" && ! "$at" > "$TOP" ]] || die "expected between $START and $TOP"
  sums=$(r -F' ' -c "select name, md5(convert_to(btrim(array_to_string(statements, ''), E' \n\t\r'), 'UTF8')) from supabase_migrations.schema_migrations") || die "the history could not be read"
  for f in "$M"/*.sql; do n=$(basename "$f" .sql); have=$(awk -v n="$n" '$1 == n {print $2}' <<<"$sums")
    if [[ "$NOT_THERE" == *" ${n%%_*} "* ]]; then [ -z "$have" ] || { echo "  $n is there and should not be"; bad=1; }; continue; fi
    [[ "${n%%_*}" > "$at" ]] && continue
    want=$(python3 -I -c 'import sys,hashlib; print(hashlib.md5(open(sys.argv[1],"rb").read().strip(b" \n\t\r")).hexdigest())' "$f")
    [ "$want" = "$have" ] || { echo "  $n: ${have:+other text than our file}${have:-is not on production}"; bad=1; }; done
  while read -r n _; do [ -z "$n" ] || [ -e "$M/$n.sql" ] || { echo "  $n is on production and not in this checkout"; bad=1; }; done <<<"$sums"
  [ $bad = 0 ] || die "production is not what was rehearsed. Nothing was changed; show this list to Claude"
  echo "every migration up to $at is there, with exactly our text"
}
quiet() { local n; n=$(r -c "select count(*) from cron.job_run_details where status in ('starting', 'running') and start_time > now() - interval '1 hour'" 2>/dev/null || echo 0); [ "$n" = 0 ] || die "$n scheduled jobs are running: wait a minute and start again"
  n=$(r -c "select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '30 seconds' and state <> 'idle'"); [ "$n" = 0 ] || die "$n transactions have been open for more than 30 seconds"; }
sure() { local w
  [[ "${RELEASE_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]] || die "RELEASE_COMMIT: the full commit that was approved"
  [ "$(git -C "$ROOT" rev-parse HEAD)" = "$RELEASE_COMMIT" ] || die "this checkout is not the approved commit"
  [ -z "$(git -C "$ROOT" status --porcelain -- supabase scripts src)" ] || die "there are uncommitted changes"
  [ -n "${APPROVED:-}" ] || die 'APPROVED="who, when": the written approval of this release'
  [[ "${BACKUP_VERIFIED:-}" =~ [0-9a-f]{64} ]] || die 'BACKUP_VERIFIED="who, when, sha256": the backup, verified on two computers'
  python3 -I -c 'import sys,datetime as d
t = d.datetime.strptime(sys.argv[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=d.timezone.utc); a = (d.datetime.now(d.timezone.utc) - t).total_seconds(); sys.exit(not 0 <= a <= 6 * 3600)' "${BACKUP_AT:-}" 2>/dev/null || die "BACKUP_AT: the time in the backup's name, not older than 6 hours"
  [ "${SITE_CLOSED:-}" = yes ] || die "close the site first, then SITE_CLOSED=yes"
  quiet; echo "commit $RELEASE_COMMIT; approved: $APPROVED; backup: $BACKUP_VERIFIED"
  printf 'This changes PRODUCTION: %s. Type PRODUCTION %s: ' "$1" "$2"; read -r w; [ "$w" = "PRODUCTION $2" ] || die "nothing was changed"
  echo "$(date -u +%FT%TZ) $1 | $RELEASE_COMMIT | $APPROVED | $BACKUP_VERIFIED" >> "$OUT/log"; }
one() { local f=$1 n; n=$(basename "$f" .sql)
  { printf '\\set n %s\n\\set body `cat "$RELEASE_FILE"`\n' "$n"; cat "$f"; printf '\n;insert into supabase_migrations.schema_migrations (version, name, statements) values (to_char(clock_timestamp() at time zone '"'UTC', 'YYYYMMDDHH24MISS'"'), :'"'n'"', array[:'"'body'"']);\n'; } \
    | RELEASE_FILE="$f" q -1 -c "set local lock_timeout = '15s'" -f - >/dev/null || die "$n failed and was not applied. Those before it stay"
  echo "applied $n"; echo "$(date -u +%FT%TZ) applied $n" >> "$OUT/log"; sleep 1; }   # the history's key is the second
compare() { local t=$1; counts > "$OUT/$t.after"; money > "$OUT/$t.money.after"
  fewer "$OUT/$t.before" "$OUT/$t.after" || die "these tables lost rows. Keep the site closed"
  diff "$OUT/$t.money.before" "$OUT/$t.money.after" > "$OUT/$t.diff" || die "students, prices or money changed: $(grep -oE '^[<>] [a-z_]+' "$OUT/$t.diff" | sort -u | tr '\n' ' '). Keep the site closed"
  echo "no table lost a row; $MONEY: unchanged"; }

case "${1:-}" in
  check) check; quiet; echo "no job is running; numbers:"; counts | grep -E '^(public\.(centers|memberships|students|invoices|payments|submissions)|auth\.users) ' ;;
  apply)
    check; at=$(last); list=(); for f in "$M"/*.sql; do n=$(basename "$f"); n=${n%%_*}; [[ "$n" > "$at" && ! "$n" > "$TOP" && "$NOT_THERE" != *" $n "* ]] && list+=("$f"); done
    [ ${#list[@]} -gt 0 ] || die "nothing is missing: production is at $at"
    sure "apply ${#list[@]} migrations after $at" "$TOP"
    # the columns and the numbers of before the first file count, also when it goes on after a stop
    if [ "$at" = "$START" ]; then columns > "$OUT/columns"; counts > "$OUT/release.before"; money > "$OUT/release.money.before"; fi
    [ -s "$OUT/release.money.before" ] || die "the numbers of before the release are missing in $OUT"
    for f in "${list[@]}"; do one "$f"; done; q -c "notify pgrst, 'reload schema'"; compare release; check
    echo "NOW: scripts/production-release.sh after, then the app of this commit" ;;
  after)
    [ "$(last)" = "$TOP" ] || die "production is at $(last)"
    r -f - > "$OUT/after" <<'SQL'
select case when ok then 'ok   ' else 'STOP ' end || what from (values
  ('the overall AI limit is $30 or less', (select cap_usd <= 30 from app.ai_total)),
  ('AI for the library, speaking and follow-up questions is off', (select not library_on and not speaking_on and not followups_on from app.ai_total)),
  ('no centre releases AI grades by itself', not exists (select 1 from public.centers where assessment_policy::text = 'auto_release') and not exists (select 1 from public.center_ai_limits where auto_release_allowed)),
  ('no centre is in the AI beta', not exists (select 1 from public.ai_beta_centers)),
  ('no centre has AI without a budget', not exists (select 1 from public.center_ai_limits where no_budget_cap)),
  ('deleting old uploads is off', (select not delete_on from public.storage_cleanup_settings)),
  ('every table has row level security', not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity)),
  ('the files of the Library and of homework are private', not exists (select 1 from storage.buckets where public and id not in ('library-podcasts'))),
  ('no answer key can be read by people', not exists (select 1 from unnest(array['library_answer_keys', 'library_test_keys', 'library_set_keys']) t where has_table_privilege('anon', 'public.' || t, 'select'))),
  ('only the server may count wrong passwords', (select count(*) = 2 and not bool_or(has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('login_attempt_start', 'login_attempt_end'))),
  ('the database and the marking queue share a secret', exists (select 1 from vault.secrets where name = 'assessment_dispatch_secret')),
  ('the marking queue''s address is set', exists (select 1 from vault.secrets where name = 'assessment_dispatch_url'))) v (what, ok);
SQL
    cat "$OUT/after"; [ "$(grep -cE '^(ok|STOP)' "$OUT/after")" = 12 ] || die "not every setting was looked at"
    ! grep -q '^STOP' "$OUT/after" || die "put these right before the app is opened" ;;
  undo)
    n="${2:-}"; [ "$(last)" = "$n" ] && [[ "$n" > "$START" ]] || die "production is at $(last): only the newest can be rolled back, and nothing up to $START"
    f=$(ls "$ROOT/supabase/rollback/$n"_*.sql) || die "no rollback for $n"
    [ -s "$OUT/columns" ] || die "the numbers of before the release are missing in $OUT"
    sure "roll back $n (the older app is back FIRST)" "$n"; counts > "$OUT/undo-$n.before"; money > "$OUT/undo-$n.money.before"
    ok=(); [ "${SETS_EXPORTED:-}" = yes ] && ok=(-c "set jamy.sets_exported = 'yes'"); [ "${LOGINS_KEPT:-}" = yes ] && ok+=(-c "set jamy.student_logins = 'keep'")
    q -1 ${ok[@]+"${ok[@]}"} -f "$f" -c "delete from supabase_migrations.schema_migrations where name like '$n\\_%'" >/dev/null || die "the rollback of $n failed: nothing was changed"
    q -c "notify pgrst, 'reload schema'"; money > "$OUT/undo-$n.money.after"; diff "$OUT/undo-$n.money.before" "$OUT/undo-$n.money.after" >/dev/null || die "students, prices or money changed"
    echo "$(date -u +%FT%TZ) rolled back $n" >> "$OUT/log"; echo "production is at $(last)" ;;
  *) die "check | apply | after | undo NNNN" ;;
esac
