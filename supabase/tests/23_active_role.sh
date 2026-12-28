#!/usr/bin/env bash
# Active role and academic permissions (0079): concurrency and rollback.
#   77b. two tabs of one session switching at once leave exactly one choice
#   77c. the rollback restores the 0078 schema exactly; re-applying works
#   77e. racing coin authorizations leave one row and one audit entry
#   77f. two people racing for one invite code: one membership
# Runs after 10_access_and_flows.sql (uses its centre and users).
set -euo pipefail
DB=${DB:-linguabc_test}
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
fail() { echo "FAIL: $*"; exit 1; }

# ---------------------------------------------------------------- 77b
OWNER=$(q "select id from memberships where center_id = (select id from centers where slug = 'alpha') and role = 'owner'")
MENTOR=$(q "select m.id from memberships m join centers c on c.id = m.center_id where c.slug = 'alpha' and m.role = 'mentor' and m.user_id = '00000000-0000-0000-0000-0000000000a1'")
[ -n "$OWNER" ] && [ -n "$MENTOR" ] || fail "fixtures missing"
SESSION=44444444-4444-4444-8444-444444444444
# from 0097 a token counts only while its session exists
q "insert into auth.sessions (id, user_id) select s::uuid, '00000000-0000-0000-0000-0000000000a1' from unnest(array['$SESSION', '66666666-6666-4666-8666-666666666666']) s on conflict do nothing" >/dev/null
switch() {
  psql -qtA -d "$DB" <<SQL >/dev/null 2>&1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","session_id":"$SESSION"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.2);
select * from set_active_membership('$1');
SQL
}
for i in 1 2 3 4 5; do switch "$OWNER" & switch "$MENTOR" & done; wait
n=$(q "select count(*) from active_roles where session_id = '$SESSION'")
[ "$n" = 1 ] || fail "expected one choice for the session, found $n"
echo "77b. racing switches in one session leave exactly one choice"

# ---------------------------------------------------------------- 77e
# The owner double-clicks "allow coins": one authorization, audited once.
ACAD=$(q "select m.id from memberships m join centers c on c.id = m.center_id where c.slug = 'alpha' and m.role = 'academic_manager' and m.user_id = '00000000-0000-0000-0000-0000000000a3'")
[ -n "$ACAD" ] || fail "academic manager missing"
q "delete from coin_adjusters where membership_id = '$ACAD'" >/dev/null
before=$(q "select count(*) from audit_log where table_name = 'coin_adjusters' and row_id = '$ACAD' and action = 'insert'")
grant() {
  psql -qtA -d "$DB" <<SQL >/dev/null 2>&1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","session_id":"66666666-6666-4666-8666-666666666666"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.2);
select set_coin_adjuster('$ACAD', true, 'Runs the speaking club rewards');
SQL
}
for i in 1 2 3 4 5 6; do grant & done; wait
[ "$(q "select count(*) from coin_adjusters where membership_id = '$ACAD'")" = 1 ] || fail "expected one authorization"
after=$(q "select count(*) from audit_log where table_name = 'coin_adjusters' and row_id = '$ACAD' and action = 'insert'")
[ "$((after - before))" = 1 ] || fail "expected one audit row, got $((after - before))"
echo "77e. racing coin authorizations leave one row and one audit entry"

# Two people race for one invite code: exactly one membership gets it.
q "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'race1@a.uz'), ('00000000-0000-0000-0000-0000000000f2', 'race2@a.uz') on conflict do nothing" >/dev/null
CODE=$(psql -qtA -d "$DB" <<SQL | tail -1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select invite_code from invite_member((select id from centers where slug = 'alpha'), 'mentor', 'Race');
SQL
)
[ -n "$CODE" ] || fail "no invite code"
take() {
  psql -qtA -d "$DB" <<SQL >/dev/null 2>&1
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000$1","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select pg_sleep(0.2);
select accept_invite('$CODE');
SQL
}
take f1 & take f2 & wait
n=$(q "select count(*) from memberships where full_name = 'Race' and user_id is not null")
[ "$n" = 1 ] || fail "expected one accepted invite, found $n"
echo "77f. two people racing for one invite: one membership"

# ---------------------------------------------------------------- 77c
cd "$(dirname "$0")/.."
R=${DB}_rb79
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" -c "create database ${R}_ref" >/dev/null 2>&1
for d in "$R" "${R}_ref"; do
  psql -q -1 -v ON_ERROR_STOP=1 -d "$d" -f tests/00_supabase_stub.sql >/dev/null 2>&1
  for f in migrations/*.sql; do
    n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 79 ] && continue
    psql -q -1 -v ON_ERROR_STOP=1 -d "$d" -f "$f" >/dev/null 2>&1
  done
done
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/0079_active_role_and_academic_permissions.sql >/dev/null 2>&1 || fail "0079 does not apply"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/0079_active_role_and_academic_permissions.down.sql >/dev/null 2>&1 || fail "the rollback does not run"
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then
  head -30 "$OUT/schema.diff"; fail "rollback does not restore the 0078 schema"
fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/0079_active_role_and_academic_permissions.sql >/dev/null 2>&1 || fail "re-applying 0079 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "77c. rollback restores the 0078 schema exactly; re-apply works"
