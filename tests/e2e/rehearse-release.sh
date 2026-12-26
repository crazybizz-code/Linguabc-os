#!/usr/bin/env bash
# Rehearses the release to staging, in its approved order, on a LOCAL Supabase
# stack that starts in staging's shape and keeps its data from step to step:
# signed-in browser suites after every change of the app or the database, then
# the way back. docs/RELEASE-0090.md has the results.
#
#   tests/e2e/local-stack.sh first, for the CLI and the stack ($WORK/sb running, empty)
#   $WORK/app-A  the app on staging now    \
#   $WORK/app-B  the base release           > built worktrees (next build with $WORK/env.e2e)
#   $WORK/app-C  the app that needs 0092   /
#   tests/e2e/rehearse-release.sh [from-step]
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"   # the suites come from here, the same for every app
WORK="${WORK:-/tmp/jamy-e2e}"; OUT="$WORK/out"; mkdir -p "$OUT"
URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
NOT_ON_STAGING='0029|0030|0033'
set -a; . "$WORK/env.e2e"; set +a
p() { psql "$URL" -qtA -v ON_ERROR_STOP=1 "$@"; }
say() { printf '\n=== %s  %s\n' "$(date +%T)" "$*"; }
rm -f "$OUT/failed"
note() { echo "$1" | tee -a "$OUT/summary"; }

apply() { for n in "$@"; do f=$(ls "$WORK/app-C/supabase/migrations/$n"_*.sql); p -1 -f "$f" >/dev/null 2>"$OUT/err" && note "  applied $(basename "$f")" || { cat "$OUT/err"; note "  FAILED to apply $n"; exit 1; }; done; p -c "notify pgrst, 'reload schema'"; sleep 2; }
undo()  { for n in "$@"; do f=$(ls "$WORK/app-C/supabase/rollback/$n"_*.sql); p -1 -f "$f" >/dev/null 2>"$OUT/err" && note "  rolled back $n" || { cat "$OUT/err"; note "  FAILED to roll back $n"; exit 1; }; done; p -c "notify pgrst, 'reload schema'"; sleep 2; }
app() {   # app A|B|C
  [ -f "$WORK/app.pid" ] && kill "$(cat "$WORK/app.pid")" 2>/dev/null; sleep 1
  (cd "$WORK/app-$1" && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3100) > "$OUT/app-$1.log" 2>&1 & echo $! > "$WORK/app.pid"
  for _ in $(seq 60); do curl -sf -o /dev/null http://localhost:3100/login && break; sleep 0.5; done; APP=$1
}
# Every public table's row count: a step may add what its suites make, never lose any.
counts() { p -c "select string_agg(format('select %L as t, count(*) as n from public.%I', tablename, tablename), ' union all ' order by tablename) from pg_tables where schemaname = 'public'" > "$OUT/q"; p -c "$(cat "$OUT/q") order by 1" > "$OUT/counts-$1"; }
lost() { join -t'|' -j1 "$OUT/counts-$1" "$OUT/counts-$2" | awk -F'|' '$3 < $2 {print "  LOST ROWS in " $1 ": " $2 " -> " $3}' | tee -a "$OUT/summary"; note "  row counts kept across $2 (tables compared: $(join -t'|' -j1 "$OUT/counts-$1" "$OUT/counts-$2" | wc -l))"; }
# suite <label> <script> <people>: people = a suffix, so each run has its own centre and accounts
suite() {
  local label=$1 name=$2 who=$3 tel dir="$WORK/app-$APP/tests/e2e" log="$OUT/$1-$2-$3.log"
  case $who in s??) tel="${who#s}50" ;; s*) tel="${who#s}100" ;; *) tel="0$((${who#t} + 1))00" ;; esac   # phone numbers are unique too
  sed -E "s/qa\.([a-z]+)@linguabc\.test/qa.\1.$who@linguabc.test/g; s/qa\.\\$\{who\}@/qa.\${who}.$who@/; s/\+99890100/+9989$tel/g; s/QA (Assess|Pilot) Centre/QA \1 Centre $who/g" "$ROOT/tests/e2e/$name.mjs" > "$dir/.run-$who-$name.mjs"
  (cd "$WORK/app-$APP" && PSQL="$WORK/psql.sh" QA_OUT="$OUT/shots-$label-$name" QA_SHOTS="$OUT/shots-$label-$name" timeout 600 node --no-warnings "tests/e2e/.run-$who-$name.mjs") > "$log" 2>&1
  local code=$? ok bad; ok=$(grep -c '^PASS' "$log"); bad=$(grep -c '^FAIL' "$log")
  note "  app $APP | $name ($who) | $ok passed, $bad failed, exit $code"; grep '^FAIL' "$log" | sed 's/^/      /' | tee -a "$OUT/summary"
  [ "$bad" = 0 ] && [ "$code" = 0 ] || touch "$OUT/failed"
}
# Two lines of suites at once: they have their own centres and people. "a; b" "c": a then b, beside c.
both() { (eval "$1") & local one=$!; (eval "$2") & wait $one $!; }
cat > "$WORK/psql.sh" <<SH
#!/usr/bin/env bash
# the suites ask for a local database by name; this is it
a=(); while [ \$# -gt 0 ]; do [ "\$1" = -d ] && { shift 2; continue; }; a+=("\$1"); shift; done; exec psql "$URL" "\${a[@]}"
SH
chmod +x "$WORK/psql.sh"; export QA_DB_URL="$URL"

step0() { : > "$OUT/summary"; say "0. staging today: 0001-0082 (without $NOT_ON_STAGING), app A"
  p -c "create extension if not exists pg_cron" -c "create extension if not exists pg_net"
  for f in "$WORK"/app-C/supabase/migrations/*.sql; do n=$(basename "$f"); n=${n%%_*}; [ "$((10#$n))" -le 82 ] || continue; [[ "$n" =~ ^($NOT_ON_STAGING)$ ]] && continue; p -1 -f "$f" >/dev/null 2>"$OUT/err" || { cat "$OUT/err"; exit 1; }; done
  p -f "$WORK/app-C/supabase/local/seed.sql" >/dev/null
  p -c "select vault.create_secret('http://host.docker.internal:3100/api/assessments/dispatch', 'assessment_dispatch_url')" -c "select vault.create_secret('$ASSESSMENT_DISPATCH_SECRET', 'assessment_dispatch_secret')" -c "select count(cron.alter_job(jobid, active := true)) from cron.job" >/dev/null
  note "0. app A on 0082 (staging today)"; app A; both "suite 0 assessment-qa s1" "suite 0 pilot-qa s2"; counts 0; }
step1() { say "1. 0083-0087, app A still running"; note "1. 0083-0087 under app A"; apply 0083 0084 0085 0086 0087; counts 1; lost 0 1; both "suite 1 roles-qa s1" "suite 1 pilot-qa s3"; }
step2() { say "2-3. base release on 0087"; note "2-3. app B on 0087"; app B; both "suite 2 assessment-qa s4; suite 2 roles-qa s4" "suite 2 pilot-qa s5"; counts 3; }
step4() { say "4-5. 0088, 0089"; note "4-5. app B on 0089"; apply 0088 0089; counts 4; lost 3 4; both "suite 4 assessment-qa s7; suite 4 roles-qa s7" "suite 4 pilot-qa s6"; counts 5; }
step6() { say "6. 0090 under app B"; note "6. app B on 0090"; apply 0090; counts 6; lost 5 6; both "suite 6 assessment-qa s9; suite 6 roles-qa s9" "suite 6 pilot-qa s8"; counts 7; }
step6b() { say "6b. 0091, 0092 under app B"; note "6b. app B on 0092"; apply 0091 0092; counts 6b; lost 7 6b; both "suite 6b assessment-qa s16" "suite 6b pilot-qa s17"; counts 7; }
step7() { say "7-8. app C on 0092"; note "7-8. app C on 0092"; app C; both "suite 7 assessment-qa t1; suite 7 roles-qa t1; suite 7 p2-qa t1" "suite 7 pilot-qa t2"; suite 7 speaking-qa t1; suite 7 ai-protection-qa t1; counts 8; }
# ---- the way back, with the data all of that made
step8() { say "back: app B on 0092"; note "back 1. app B again, on 0092"; app B; suite 8 assessment-qa s11; suite 8 roles-qa s11; counts 9; lost 8 9; }
step9() { say "back: 0092, 0091, 0090 rolled back"; note "back 2. 0092, 0091 and 0090 rolled back under app B"
          p -c "delete from public.submission_followups where prompt is not null"   # its rollback refuses while a student has answered an AI question: export them first
          undo 0092 0091; counts 9; undo 0090; counts 10; lost 9 10; both "suite 9 assessment-qa s12" "suite 9 pilot-qa s13"
          note "wrong order: app C without 0090"; app C; QA_WITHOUT_0090=1 suite 9 ai-protection-qa t1; app B; counts 11; }
step10() { say "back: 0089, 0088 rolled back, app A"; note "back 3. 0089 and 0088 rolled back, app A"; undo 0089 0088; app A; counts 12; lost 11 12; both "suite 10 assessment-qa s14" "suite 10 pilot-qa s15"; counts 13; }
step11() { say "forward again"; note "forward again: 0088-0092 on that data, app C"; apply 0088 0089 0090 0091 0092; app C; counts 14; lost 13 14; suite 11 assessment-qa t3; suite 11 roles-qa t3; suite 11 speaking-qa t3; suite 11 ai-protection-qa t3; }
case "${1:-all}" in all) for s in 0 1 2 4 6 6b 7 8 9 10 11; do "step$s"; done ;; *) APP=${APP:-A}; for s in "$@"; do "step$s"; done ;; esac
if [ -e "$OUT/failed" ]; then echo "SOME SUITES FAILED"; exit 1; else echo "ALL SUITES PASSED"; fi
