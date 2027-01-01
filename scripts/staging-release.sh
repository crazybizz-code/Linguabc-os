#!/usr/bin/env bash
# The database steps of the staging release (docs/STAGING-RELEASE-PLAN.md),
# one by one, in the approved order, on STAGING ONLY. `supabase db push` does
# not work there: staging's history uses timestamps, our files numbers.
#
#   export STAGING_DB_URL='postgresql://...'       from Supabase, Connect, Session pooler. Never write it into a file
#   scripts/staging-release.sh check               reads only: is staging what we rehearsed on?
#   scripts/staging-release.sh apply 1|4|6|6b      1: 0083-0087  4: 0088-0089  6: 0090  6b: 0091-0092
#   scripts/staging-release.sh apply library       afterwards, approved on its own: 0094 (docs/LIBRARY-IMPORT.md)
#   scripts/staging-release.sh apply integrity     after the library, approved on its own: 0095 (payments, attendance, password links)
#   scripts/staging-release.sh apply payroll       after that, approved on its own: 0096 (pay for lessons marked after the approval)
#   scripts/staging-release.sh apply recovery      after that, approved on its own: 0097 (password links go to the student's Telegram; ended sessions stop at once). Release the app right after it
#   scripts/staging-release.sh apply storage       after bands, approved on its own: 0105 (unused uploads: found, listed; deleting stays off)
#   scripts/staging-release.sh apply bands         after beta, approved on its own: 0104 (right answers first, practice bands)
#   scripts/staging-release.sh apply beta          after levels, approved on its own: 0103 (no AI mark without the chart; the supervised beta, off)
#   scripts/staging-release.sh apply levels        after ielts, approved on its own: 0102 (General English by level, whole sentences, mixed homework)
#   scripts/staging-release.sh apply ielts         after materials, approved on its own: 0101 (whole IELTS tests and their parts as homework)
#   scripts/staging-release.sh apply materials     after workflow, approved on its own: 0100 (pictures, files and own audio in homework)
#   scripts/staging-release.sh apply workflow      after homework, approved on its own: 0099 (mentors' daily work with homework)
#   scripts/staging-release.sh apply homework      after that, approved on its own: 0098 (right marking, courses, the guarded answer bank; docs/HOMEWORK-P0.md)
#   scripts/staging-release.sh apply answers       the Library release, approved on its own: 0106-0108 (docs/RELEASE-INTEGRATED.md). Enough for the smaller app 7769294
#   scripts/staging-release.sh apply sets          right after answers, for the whole Library: 0109-0110. The Library app needs both steps
#   scripts/staging-release.sh apply approval      right after sets: 0111 (approving keeps the AI's result). Never before them (docs/RELEASE-INTEGRATED.md)
#   scripts/staging-release.sh apply dates         right after approval: 0112 (the centre's own day; docs/CENTRE-DATES.md)
#   scripts/staging-release.sh apply guard         right after dates, approved on its own: 0114 (wrong passwords are counted; docs/LOGIN-LIMITS.md). 0113 stays unused (docs/MIGRATION-NUMBERS.md)
#   scripts/staging-release.sh apply logins        right after guard, approved on its own: 0115 (student logins; docs/STUDENT-LOGINS.md)
#   scripts/staging-release.sh undo 0092           one rollback; the newest first
#   SETS_EXPORTED=yes scripts/staging-release.sh undo 0110    with Library sets in the database (docs/RELEASE-INTEGRATED.md, the way back)
#   LOGINS_KEPT=yes scripts/staging-release.sh undo 0115      with student logins in use (docs/STUDENT-LOGINS.md, the way back)
#
# apply and undo need BACKUP_VERIFIED="who, when" and ask for the word STAGING.
# Each file and its line in the history are one transaction: both or neither.
# It stops at the first error, and when a table has fewer rows than before.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; M="$ROOT/supabase/migrations"
STAGING=lgpxwpbaygwlaakajofb; PRODUCTION=qycffcuuavtlojkxrkiz; NOT_ON_STAGING=' 0029 0030 0033 '
die() { echo "STOP: $*" >&2; exit 1; }
! ls "$M"/0113_*.sql >/dev/null 2>&1 || die "0113 stays unused: student logins are 0115 (docs/MIGRATION-NUMBERS.md)"
[ -n "${STAGING_DB_URL:-}" ] || die "set STAGING_DB_URL first"
case "$STAGING_DB_URL" in *"$PRODUCTION"*) die "this is PRODUCTION's address";; esac
# a rehearsal on this computer's own database is the only other thing allowed
if [ "${REHEARSAL:-}" = local ]; then [[ "$STAGING_DB_URL" =~ ^postgresql:///[a-z_]+$ ]] || die "REHEARSAL=local takes only postgresql:///name"
else case "$STAGING_DB_URL" in *"$STAGING"*) ;; *) die "this is not staging's address";; esac; fi
q() { psql "$STAGING_DB_URL" -X -qtA -v ON_ERROR_STOP=1 "$@"; }
last() { q -c "select left(name, 4) from supabase_migrations.schema_migrations order by name collate \"C\" desc limit 1"; }
file() { local f; f=$(ls "$M/$1"_*.sql 2>/dev/null) || die "no migration $1"; echo "$f"; }
counts() { local sql; sql=$(q -c "select string_agg(format('select %L, count(*) from public.%I', tablename, tablename), ' union all ' order by tablename) from pg_tables where schemaname = 'public'"); q -F' ' -c "$sql" | LC_ALL=C sort; }
fewer() { LC_ALL=C join "$1" "$2" | awk '$3 < $2 {print "  " $1 ": " $2 " -> " $3; bad = 1} END {exit bad}'; }

check() {
  local bad=0 n f want have at sums; at=$(last)
  echo "staging stands at $at"; [ -n "$at" ] || die "no history on staging"
  sums=$(q -F' ' -c "select name, md5(convert_to(btrim(array_to_string(statements, ''), E' \n\t\r'), 'UTF8')) from supabase_migrations.schema_migrations") || die "the history could not be read"
  while read -r n want; do
    [[ "$NOT_ON_STAGING" == *" ${n%%_*} "* ]] && continue; [[ "${n%%_*}" > "$at" ]] && continue
    have=$(awk -v n="$n" '$1 == n {print $2}' <<<"$sums")
    [ "$want" = "$have" ] || { echo "  $n: ${have:+other text than our file}${have:-is not on staging}"; bad=1; }
  done < <(python3 -c 'import sys,hashlib,os
for f in sys.argv[1:]: print(os.path.basename(f)[:-4], hashlib.md5(open(f,"rb").read().strip(b" \n\t\r")).hexdigest())' "$M"/*.sql)
  [ $bad = 0 ] && echo "every migration up to $at is there, with exactly our text" || die "staging is not what was rehearsed"
}
sure() {
  [ -n "${BACKUP_VERIFIED:-}" ] || die 'the backup has to be restored and checked first: BACKUP_VERIFIED="name, date"'
  [ -z "$(git -C "$ROOT" status --porcelain -- supabase)" ] || die "supabase/ has uncommitted changes"
  echo "backup verified by: $BACKUP_VERIFIED"; printf 'Type STAGING to %s: ' "$1"; read -r w; [ "$w" = STAGING ] || die "nothing was changed"
}
OUT="${RELEASE_OUT:-$ROOT/release-out}"
around() {   # around <label> <command...>: rows before and after, and the reload the API needs
  mkdir -p "$OUT"; local t; t="$OUT/$(date -u +%Y%m%dT%H%M%SZ)-$1"; shift
  counts > "$t.before"; "$@"; q -c "notify pgrst, 'reload schema'"; counts > "$t.after"
  fewer "$t.before" "$t.after" || die "these tables lost rows. See $t.before"
  echo "no table lost a row ($(wc -l < "$t.before") tables, kept in $OUT)"
}
one() { local f=$1 n; n=$(basename "$f" .sql)
  { printf '\\set n %s\n\\set body `cat "$RELEASE_FILE"`\n' "$n"; cat "$f"; printf '\n;insert into supabase_migrations.schema_migrations (version, name, statements) values (to_char(clock_timestamp() at time zone '"'UTC', 'YYYYMMDDHH24MISS'"'), :'"'n'"', array[:'"'body'"']);\n'; } \
    | RELEASE_FILE="$f" q -1 -c "set local lock_timeout = '15s'" -f - >/dev/null || die "$n failed and was not applied. Those before it stay"
  echo "applied $n"; sleep 1; }   # the history's key is the second
back() { local r; r=$(ls "$ROOT/supabase/rollback/$1"_*.sql) || die "no rollback for $1"
  local ok=(); [ "${SETS_EXPORTED:-}" = yes ] && ok=(-c "set jamy.sets_exported = 'yes'")   # 0109 and 0110 ask for it while there are sets
  [ "${LOGINS_KEPT:-}" = yes ] && ok+=(-c "set jamy.student_logins = 'keep'")   # 0115 asks for it while there are student logins
  q -1 ${ok[@]+"${ok[@]}"} -f "$r" -c "delete from supabase_migrations.schema_migrations where name like '$1\\_%'" >/dev/null || die "the rollback of $1 failed: nothing was changed"; echo "rolled back $1"; }

case "${1:-}" in
  check) check; echo "rows:"; counts ;;
  apply)
    case "${2:-}" in 1) from=0082 list="0083 0084 0085 0086 0087";; 4) from=0087 list="0088 0089";; 6) from=0089 list="0090";; 6b) from=0090 list="0091 0092";;
      library) from=0092 list="0094"; [ "$(last)" = 0093 ] && from=0093;; integrity) from=0094 list="0095";; payroll) from=0095 list="0096";; recovery) from=0096 list="0097";; homework) from=0097 list="0098";; workflow) from=0098 list="0099";; materials) from=0099 list="0100";; ielts) from=0100 list="0101";; levels) from=0101 list="0102";; beta) from=0102 list="0103";; bands) from=0103 list="0104";; storage) from=0104 list="0105";; answers) from=0105 list="0106 0107 0108";; sets) from=0108 list="0109 0110";; approval) from=0110 list="0111";; dates) from=0111 list="0112";; guard) from=0112 list="0114";; logins) from=0114 list="0115";; *) die "apply 1, 4, 6, 6b, library, integrity, payroll, recovery, homework, workflow, materials, ielts, levels, beta, bands, storage, answers, sets, approval, dates, guard or logins";; esac
    at=$(last); if [ "$at" != "$from" ]; then [[ " $list " == *" $at "* && "$at" != "${list##* }" ]] && list="${list#*"$at" }" || die "staging is at $at; step $2 starts at $from"; fi
    check; sure "apply $list"
    todo() { for n in $list; do one "$(file "$n")"; done; }; around "apply-$2" todo; echo "staging is at $(last). Now do the checks of this step before the next one" ;;
  undo)
    [ "$(last)" = "${2:-}" ] && [[ "$2" > 0082 ]] || die "staging is at $(last): only the newest can be rolled back, and nothing before 0083"
    sure "roll back $2 (put the older app back FIRST)"; mkdir -p "$OUT"; counts > "$OUT/$(date -u +%Y%m%dT%H%M%SZ)-undo-$2.before"
    back "$2"; q -c "notify pgrst, 'reload schema'"; echo "staging is at $(last)" ;;
  *) die "check | apply 1|4|6|6b|library|integrity|payroll|recovery|homework|workflow|materials|ielts|levels|beta|bands|storage|answers|sets|approval|dates|guard|logins | undo NNNN" ;;
esac
