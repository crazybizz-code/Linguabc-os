#!/usr/bin/env bash
# The same scenario as 49u_centre_dates.sh on a real clock: its own throwaway Postgres is started at each moment
# (libfaketime), on both sides of midnight in Tashkent and in UTC. Not part of run.sh: it needs `apt-get install faketime`.
#   bash supabase/tests/centre_clock.sh            every moment must be right
#   WITHOUT=0112 bash supabase/tests/centre_clock.sh    the same without that migration, to see the defect
# Run as root (it starts Postgres as the postgres user) on a machine without anything on port 54999. About a minute.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); LIB=$(ls /usr/lib/*/faketime/libfaketimeMT.so.1); PORT=54999
D=$(mktemp -d); chmod 755 "$D"; chown postgres "$D"
stop() { su postgres -c "$BIN/pg_ctl -D $D/data -m immediate stop" >/dev/null 2>&1 || true; }
trap 'stop; rm -rf "$D"' EXIT
start() { su postgres -c "TZ=UTC LD_PRELOAD=$LIB FAKETIME='@$1' FAKETIME_DONT_FAKE_MONOTONIC=1 $BIN/pg_ctl -w -D $D/data -l $D/log -o '-p $PORT -k $D -c timezone=UTC -c fsync=off' start" >/dev/null || { cat "$D/log"; exit 1; }; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -h "$D" -p $PORT -U postgres "$@"; }
su postgres -c "$BIN/initdb -D $D/data -A trust --locale=C.UTF-8" >/dev/null
start "2026-12-01 09:00:00"
q -d postgres -c "create database base"
for f in tests/00_supabase_stub.sql migrations/*.sql; do
  [ -n "${WITHOUT:-}" ] && [[ "$(basename "$f")" == "$WITHOUT"_* ]] && continue
  q -1 -d base -f "$f" >/dev/null 2>"$D/err" || { cat "$D/err"; echo "FAIL: $f"; exit 1; }
done
su postgres -c "$BIN/pg_ctl -w -D $D/data stop" >/dev/null
bad=0; n=0
# Tashkent time; UTC is five hours behind, so its day changes at 05:00
for at in "2026-12-31 23:59" "2027-01-01 00:00" "2027-01-01 02:30" "2027-01-01 04:59" "2027-01-01 05:00" "2027-01-01 13:00" \
          "2027-02-28 23:59" "2027-03-01 00:00" "2027-03-01 04:59" "2028-02-29 00:00" "2028-03-01 00:00" "2027-04-30 23:59" "2027-05-01 00:00" "2027-07-15 01:00"; do
  start "$(date -u -d "$at +0500" '+%F %T')"; n=$((n + 1))
  q -d postgres -c "create database t$n template base"
  now=$(q -d "t$n" -c "select to_char(now() at time zone 'Asia/Tashkent', 'YYYY-MM-DD HH24:MI') || ' (UTC day ' || current_date || ')'")
  out=$(q -d "t$n" -v day="${at% *}" -f tests/centre_dates.psql)
  [ "${now:0:16}" = "$at" ] || out="the clock says $now"
  if [ -z "$out" ]; then echo "right  $now"; else echo "WRONG  $now"; sed 's/^/         /' <<< "$out"; bad=1; fi
  su postgres -c "$BIN/pg_ctl -w -D $D/data stop -m fast" >/dev/null
done
[ $bad = 0 ] && echo "centre clock: $n moments right"
exit $bad
