#!/usr/bin/env bash
# Rehearses the release on production's shape, locally:
#   1. builds production's database: migrations 0001-0077 without 0029, 0030
#      and 0033 (docs/RELEASE-V1.md), with Supabase's default grants;
#   2. puts rows in it: the fixtures of that time (from git) and two centres
#      with a year of work (tests/load/seed.sql);
#   3. applies every newer migration, each in one transaction, timed;
#   4. checks that no older table lost or gained a row, and that no student,
#      price, invoice or payment changed;
#   5. backs up with pg_dump, restores into an empty database and compares
#      every table;
#   6. runs the rollbacks, newest first, and compares the schema and the rows
#      with step 2.
# New migration files are picked up by themselves; one without a rollback fails.
#
#   su postgres -c "DB=lt_rehearsal bash supabase/tests/rehearse_production.sh"
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-lt_rehearsal}
PROD_LAST=${PROD_LAST:-77}                    # production's newest migration
NOT_ON_PROD=${NOT_ON_PROD:-'0029|0030|0033'}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
fresh() { psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $1" -c "create database $1 ${2:-}" >/dev/null; }
apply() { psql -q -1 -v ON_ERROR_STOP=1 -d "$1" -f "$2" >"$OUT/log" 2>&1 || { grep -v NOTICE "$OUT/log" | head -20; fail "$2"; }; }
# grants on one object can come out in another order after a rollback; sorted, only real differences are left
schema() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | LC_ALL=C sort; }
counts() { q "$1" "select string_agg(format('select %L, count(*) from %s', c.oid::regclass, c.oid::regclass), ' union all ') || ' order by 1' from pg_class c where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace) and relkind = 'r'" > "$OUT/c.sql"; psql -qtA -d "$1" -f "$OUT/c.sql"; }
MONEY="students enrollments invoices payments invoice_credits expenses memberships"
declare -A COLS
money() { for t in $MONEY; do
    [ -n "${COLS[$t]:-}" ] || COLS[$t]=$(q "$1" "select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute where attrelid = 'public.$t'::regclass and attnum > 0 and not attisdropped")
    q "$1" "select '$t', md5(coalesce(string_agg(x, '|' order by x), '')) from (select row(${COLS[$t]})::text x from public.$t) r"
  done; }

# 1. production's shape
fresh "$DB"; apply "$DB" tests/00_supabase_stub.sql
q "$DB" "alter default privileges in schema public grant all on functions to anon, authenticated, service_role"   # as on a real project
new=()
for f in migrations/*.sql; do
  n=$(basename "$f"); n=${n%%_*}
  if [[ "$n" =~ ^($NOT_ON_PROD)$ ]]; then continue; fi
  if [ $((10#$n)) -le "$PROD_LAST" ]; then apply "$DB" "$f"; else new+=("$f"); fi
done
echo "1. production's shape: 0001-$(printf %04d "$PROD_LAST") without ${NOT_ON_PROD//|/, }"

# 2. rows
git() { command git -c safe.directory='*' "$@"; }
rev=$(git log -n1 --diff-filter=A --format=%H -- "migrations/$(printf %04d "$PROD_LAST")_*" 2>/dev/null || true)
if [ -n "$rev" ] && git show "$rev:supabase/tests/10_access_and_flows.sql" > "$OUT/fixtures.sql" 2>/dev/null; then
  # section 37 tests 0033, which production does not have
  sed -i "/^.echo '37\./,/^.echo '/{/^.echo '37\./d;/^.echo '/!d}" "$OUT/fixtures.sql"
  # those fixtures say current_date, which between 19:00 and 24:00 UTC is still yesterday for the centre
  PGTZ=Asia/Tashkent psql -q -v ON_ERROR_STOP=1 -v with_audio=false -d "$DB" -f "$OUT/fixtures.sql" >"$OUT/log" 2>&1 || { tail -5 "$OUT/log"; fail "the fixtures of ${rev:0:7}"; }
  from="the test suite of ${rev:0:7} and "
else from=""; echo "   (git history not available: only the generated centres)"; fi
psql -q -v ON_ERROR_STOP=1 -v centres=2 -d "$DB" -f tests/load/seed.sql >"$OUT/log" 2>&1 || { tail -5 "$OUT/log"; fail "generated rows"; }
counts "$DB" > "$OUT/before"; money "$DB" > "$OUT/money.before"; schema "$DB" > "$OUT/schema.before"
echo "2. rows from ${from}two generated centres: $(awk -F'|' '{s+=$2} $2>0{t++} END{print s " rows in " t " of " NR " tables"}' "$OUT/before")"

# 3. the release
for f in "${new[@]}"; do
  [ -e "rollback/$(basename "$f" .sql).down.sql" ] || fail "no rollback for $(basename "$f")"
  t=$(date +%s%N); apply "$DB" "$f"; echo "   $(basename "$f" .sql): $(( ($(date +%s%N) - t) / 1000000 )) ms"
done
echo "3. ${#new[@]} newer migrations applied, each in one transaction"

# 4. nothing lost
counts "$DB" > "$OUT/after"
missing=$(LC_ALL=C join -t'|' <(LC_ALL=C sort -t'|' -k1,1 "$OUT/before") <(LC_ALL=C sort -t'|' -k1,1 "$OUT/after") -a1 -e gone -o 0,1.2,2.2 | awk -F'|' '$2 != $3 && !($1 == "storage.buckets" && $3 == $2 + 4)')   # 0084 adds the learning-materials bucket, 0092 the examiner-voice one, 0100 homework-files, 0110 library-files
[ -z "$missing" ] || { echo "$missing"; fail "rows changed in older tables (table|before|after)"; }
money "$DB" > "$OUT/money.after"
diff "$OUT/money.before" "$OUT/money.after" || fail "the release changed students, prices or money"
open=$(q "$DB" "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and p.proname <> 'invite_preview'")
[ -z "$open" ] || fail "with Supabase's default grants, signed-out visitors may call: $open"
naked=$(q "$DB" "select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")
[ -z "$naked" ] || fail "tables without row level security: $naked"
echo "4. every older table has the same number of rows; $MONEY are identical; nothing opened to signed-out visitors"

# 5. backup and restore
R=${DB}_restored
t=$(date +%s%N); pg_dump -Fc -d "$DB" -f "$OUT/backup"; t1=$(date +%s%N)
fresh "$R" "template template0"
pg_restore --exit-on-error -d "$R" "$OUT/backup" 2>"$OUT/log" || { head "$OUT/log"; fail "restore"; }
t2=$(date +%s%N)
# a restored "x between a and b" check loses a pair of brackets around "a and b": ignore brackets on CHECK lines only
flat() { sed '/^ *CONSTRAINT .* CHECK /s/[()]//g' | LC_ALL=C sort; }
diff <(schema "$DB" | flat) <(schema "$R" | flat) > "$OUT/d" || { head -20 "$OUT/d"; fail "the restored schema differs"; }
sums() { q "$1" "select string_agg(format('select %L, count(*), coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from %s t', c.oid::regclass, c.oid::regclass), ' union all ') || ' order by 1' from pg_class c where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace) and relkind = 'r'" > "$OUT/c.sql"; psql -qtA -d "$1" -f "$OUT/c.sql"; }
diff <(sums "$DB") <(sums "$R") > "$OUT/d" || { head -20 "$OUT/d"; fail "restored rows differ"; }
psql -q -d postgres -c "drop database $R" >/dev/null
echo "5. backup $(( (t1 - t) / 1000000 )) ms ($(du -h "$OUT/backup" | cut -f1)), restore $(( (t2 - t1) / 1000000 )) ms: same schema, same rows in every table"

# 6. and back
for ((i = ${#new[@]} - 1; i >= 0; i--)); do apply "$DB" "rollback/$(basename "${new[$i]}" .sql).down.sql"; done
diff "$OUT/schema.before" <(schema "$DB") > "$OUT/d" || { head -40 "$OUT/d"; fail "the rollbacks do not bring production's schema back"; }
counts "$DB" > "$OUT/back"
diff <(grep -v '^storage.buckets|' "$OUT/before") <(grep -v '^storage.buckets|' "$OUT/back") || fail "the rollbacks changed the number of rows"
money "$DB" > "$OUT/money.back"
diff "$OUT/money.before" "$OUT/money.back" || fail "the rollbacks changed students, prices or money"
echo "6. ${#new[@]} rollbacks, newest first: production's schema and rows are back exactly"
[ "${KEEP:-0}" = 1 ] || psql -q -d postgres -c "drop database $DB" >/dev/null
echo "REHEARSAL PASSED"
