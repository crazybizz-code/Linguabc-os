#!/usr/bin/env bash
# 0114: wrong passwords are counted per account, per address and both, also when they come at the same moment.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through supabase/tests/run.sh}
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
h() { printf '%s' "$1" | sha256sum | cut -c1-64; }
start() { q -c "set role service_role" -c "select coalesce(public.login_attempt_start('$(h "$1")', $([ -n "${2:-}" ] && echo "'$(h "$2")'" || echo null))::text, 'no')"; }
end_() { q -c "set role service_role" -c "select public.login_attempt_end('$1', '$2')" >/dev/null; }
is() { [ "$2" = "$1" ] || fail "$3: $2, expected $1"; }
many() { q -c "insert into app.login_attempts (account, client, at) select case when '$1' = 'each' then encode(sha256(('a' || i)::bytea), 'hex') else '$(h "$1")' end, case when '$2' = 'each' then encode(sha256(('c' || i)::bytea), 'hex') else '$(h "$2")' end, clock_timestamp() - interval '$4' from generate_series(1, $3) i"; }
clear_() { q -c "delete from app.login_attempts"; }

clear_; for i in $(seq 10); do [ "$(start ann home)" != no ] || fail "attempt $i"; done
is no "$(start ann home)" "the 11th from one address"; [ "$(start ann school)" != no ] || fail "Ann can't log in from elsewhere"; [ "$(start bob home)" != no ] || fail "a brother at the same address"
is 12 "$(q -c "select count(*) from app.login_attempts")" "a refused one is not written down"
q -c "update app.login_attempts set at = at - interval '15 minutes'"; [ "$(start ann home)" != no ] || fail "after 15 minutes"; echo "10 per account and address, for 15 minutes"

clear_; many ann each 49 "1 minute"; [ "$(start ann new1)" != no ] || fail "the 50th"; is no "$(start ann new2)" "the 51st, from an address never seen"; echo "50 per account, from anywhere"
clear_; many each school 299 "1 minute"; [ "$(start x1 school)" != no ] || fail "the 300th"; is no "$(start x2 school)" "the 301st from one address"; [ "$(start x2 home)" != no ] || fail "another address pays for it"; echo "300 per address"

clear_; for i in $(seq 9); do start ann home >/dev/null; done; start ann school >/dev/null; id=$(start ann home); end_ "$id" right
is 1 "$(q -c "select count(*) from app.login_attempts")" "the right password forgets this address's mistakes, not another's"
clear_; for i in $(seq 30); do end_ "$(start ann home)" unchecked; done; is 0 "$(q -c "select count(*) from app.login_attempts")" "too busy is no wrong password"
if q -c "select public.login_attempt_end(gen_random_uuid(), 'wrong')" 2>/dev/null; then fail "another result"; fi; echo "right and unchecked ones are taken back"

clear_; for i in $(seq 40); do start ann home > "/tmp/lg49w.$$.$i" & done; wait; got=$(cat /tmp/lg49w.$$.* | grep -vc '^no$'); rm -f /tmp/lg49w.$$.*; is 10 "$got" "40 guesses at the same moment"; echo "40 at once: 10 looked at"
clear_; start ann >/dev/null; for i in $(seq 9); do start ann >/dev/null; done; is no "$(start ann)" "no address known"
clear_; many ann home 5 "61 minutes"; start bob home >/dev/null; is 1 "$(q -c "select count(*) from app.login_attempts")" "nothing is kept longer than an hour"
for r in anon authenticated; do for f in "login_attempt_start('x','y')" "login_attempt_end(gen_random_uuid(),'right')"; do if q -c "set role $r" -c "select public.$f" 2>/dev/null; then fail "$r may call $f"; fi; done; if q -c "set role $r" -c "select * from app.login_attempts" 2>/dev/null; then fail "$r reads"; fi; done
if q -c "set role service_role" -c "select * from app.login_attempts" 2>/dev/null; then fail "the server's key reads the table"; fi; echo "only the server may ask; nobody reads"

s() { pg_dump -s -d "$DB" -n public -n app | grep -vE '^(--|\\)' | sed '/^$/d' | LC_ALL=C sort | sha256sum; }
a=$(s); q -1 -f rollback/0114_login_guard.down.sql; is t "$(q -c "select to_regclass('app.login_attempts') is null and to_regprocedure('public.login_attempt_start(text,text)') is null")" "the way back"; q -1 -f migrations/0114_login_guard.sql; is "$a" "$(s)" "back and forward"; echo "back and forward: the same"
