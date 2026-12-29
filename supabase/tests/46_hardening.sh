#!/usr/bin/env bash
# 0088: who may see and renew invitation codes, provider transaction ids, the
# rewritten policies show every person exactly the rows the old ones did, and
# the rollback. Runs on its own copy of the database section 10 left ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through supabase/tests/run.sh}
M=0088_hardening
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -qtA -v ON_ERROR_STOP=1 -d "$DB" > "$OUT/a" 2>&1 <<'SQL' || { cat "$OUT/a"; fail "invitation codes, transaction ids or grants"; }
set client_min_messages = warning;
\set as_owner  'select tests.login(''a1''); set role authenticated;'
\set as_admin  'select tests.login(''a2''); set role authenticated;'
\set as_acad   'select tests.login(''a3''); set role authenticated;'
\set as_mentor 'select tests.login(''a4''); set role authenticated;'
\set as_other  'select tests.login(''b1''); set role authenticated;'
\set as_super  'reset role; select set_config(''request.jwt.claims'', '''', false);'
\set as_service 'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false);'
:as_super
delete from active_roles;
select id as c from centers where slug = 'alpha' \gset
:as_owner
select tests.assert(app.has_role(:'c', '{owner}'), 'a1 acts as the owner');
select membership_id as m_admin, invite_code as c_admin from invite_member(:'c', 'admin', 'New Admin') \gset
select membership_id as m_mentor, invite_code as c_mentor from invite_member(:'c', 'mentor', 'Owner''s Mentor') \gset
:as_admin
select tests.assert(app.has_role(:'c', '{admin}'), 'a2 acts as an administrator');
select membership_id as m_mine, invite_code as c_mine from invite_member(:'c', 'mentor', 'Admin''s Mentor') \gset

-- 82a. Nobody reads the column; an administrator gets only the codes they may issue.
select tests.expect_fail('select invite_code from memberships', 'permission denied');
select tests.expect_fail('select * from memberships', 'permission denied');
select tests.expect_count(format('select id, full_name, invite_expires_at from memberships where id = %L', :'m_admin'), 1);
select tests.assert(exists (select 1 from invite_codes(:'c') where membership_id = :'m_mine' and invite_code = :'c_mine'), 'their own invitation');
select tests.assert(not exists (select 1 from invite_codes(:'c') where membership_id in (:'m_admin', :'m_mentor')), 'not the owner''s');
:as_owner
select tests.assert((select count(*) = 3 from invite_codes(:'c') where membership_id in (:'m_mine', :'m_admin', :'m_mentor')), 'the owner sees all');
:as_acad
select tests.expect_fail('select invite_code from memberships', 'permission denied');
select tests.expect_fail(format('select * from invite_codes(%L)', :'c'), 'forbidden');
:as_mentor
select tests.expect_fail(format('select * from invite_codes(%L)', :'c'), 'forbidden');
:as_other
select tests.expect_fail(format('select * from invite_codes(%L)', :'c'), 'forbidden');

-- 82b. Renewing an owner's mentor invitation does not let the administrator take it.
:as_admin
select reissue_invite(:'m_mentor') as c_new \gset
select tests.expect_fail(format('select accept_invite(%L)', :'c_new'), 'only the owner can give');
select tests.expect_fail(format('select reissue_invite(%L)', :'m_admin'), 'only the owner');

-- 82c. A provider's transaction id comes only from the provider's webhook.
:as_super
select i.id as inv from invoices i where i.center_id = :'c' and i.status = 'open' and i.amount - app.invoice_settled(i.id) >= 2 order by i.id limit 1 \gset
select i.id as inv2 from invoices i where i.center_id = :'c' and i.status = 'open' and i.amount - app.invoice_settled(i.id) >= 2 order by i.id desc limit 1 \gset
select tests.assert(:'inv' <> :'inv2', 'two open invoices');
:as_service
select payment_id as p1 from record_payment(:'inv', 1, 'payme', null, 'ISO-82') \gset
select tests.assert((select payment_id = :'p1' from record_payment(:'inv', 1, 'payme', null, 'ISO-82')), 'a retry returns the same payment');
select tests.expect_fail(format($$select * from record_payment(%L, 1, 'payme', null, 'ISO-82')$$, :'inv2'), 'another invoice');
:as_admin
select tests.expect_fail(format($$select * from record_payment(%L, 1, 'payme', null, 'ISO-82')$$, :'inv'), 'only the payment provider');
select tests.assert((select count(*) = 1 from record_payment(:'inv', 1, 'cash')), 'cash still works');

-- 82d. Jamy's own prices and limits are not a centre's business.
select tests.expect_count('select * from ai_limit_defaults', 0);
select tests.expect_count('select * from ai_model_prices', 0);
-- Of a notification its owner may change only read_at.
select tests.expect_fail('update notifications set body = ''x''', 'permission denied');
select tests.expect_fail('truncate payments', 'permission denied');
SQL
echo "82a. invitation codes: the owner sees all, an administrator those they may issue, nobody else any"
echo "82b. renewing an owner's invitation does not open it to an administrator"
echo "82c. a provider transaction id only from the webhook, and for one invoice only"
echo "82d. platform prices, notification texts and TRUNCATE are closed to a centre's people"

# 82e. The same rows for the same people: the policies of 0082 (taken from the
# rollback) against the new ones, on every table with a policy. Two tables
# differ on purpose (82d), and the Library's answers since 0098 (49g).
C=${DB}_cmp
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $C" -c "create database $C template $DB" >/dev/null
sed -n '/^-- the policies/,/^-- end of the policies/p' rollback/$M.down.sql > "$OUT/old.sql"
[ "$(grep -c '^alter policy' "$OUT/old.sql")" -gt 50 ] || fail "the old policies were not found in the rollback"
psql -q -1 -v ON_ERROR_STOP=1 -d "$C" -f "$OUT/old.sql" >/dev/null || fail "the old policies do not apply"
for d in "$DB" "$C"; do
  psql -qtA -v ON_ERROR_STOP=1 -d "$d" > "$OUT/seen.$d" <<'SQL'
set client_min_messages = warning;
do $$
declare w record; r record; v text; s uuid;
begin
  create temp table seen (who text, tbl text, fp text);
  -- up to four people of each role, in every centre there is
  for w in select * from (select m.id, m.role, m.user_id, row_number() over (partition by m.role order by
             (exists (select 1 from groups g where g.mentor_id = m.id) or exists (select 1 from mock_sessions x where x.examiner_id = m.id)
              or exists (select 1 from guardians x where x.membership_id = m.id) or exists (select 1 from students x where x.membership_id = m.id)) desc, m.created_at, m.id) k
             from memberships m where m.status = 'active' and m.user_id is not null) x where k <= 4 loop
    s := md5(w.id::text)::uuid;
    delete from active_roles where user_id = w.user_id;
    insert into auth.sessions (id, user_id) values (s, w.user_id) on conflict (id) do nothing;   -- 0097
    insert into active_roles (user_id, session_id, membership_id) values (w.user_id, s, w.id);
    perform set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated', 'session_id', s, 'aal', 'aal2')::text, true);
    for r in select c.oid::regclass as t, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and c.relname not in ('ai_limit_defaults', 'ai_model_prices', 'library_answer_keys') and has_any_column_privilege('authenticated', c.oid, 'select') order by 2 loop
      set local role authenticated;
      execute format('select count(*) || '' '' || coalesce(md5(string_agg(x, '','' order by x)), '''') from (select concat_ws(''/'', %s) x from %s) q',
        (select string_agg(format('%I', attname), ', ' order by attnum) from pg_attribute where attrelid = r.t::oid and attnum > 0 and not attisdropped
           and has_column_privilege('authenticated', attrelid, attnum, 'select') and format_type(atttypid, null) in ('uuid', 'text', 'bigint', 'integer', 'date', 'timestamp with time zone')), r.t) into v;
      reset role;
      insert into seen values (w.role || ' ' || w.id, r.relname, v);
    end loop;
  end loop;
end $$;
select who, tbl, fp from seen order by 1, 2;
SQL
done
# since 0108, on purpose: students and parents do not read the Library. Theirs has to be empty; everything else is compared
theirs='^(student|parent) [^|]*\|library_items\|'
[ "$(grep -cE "$theirs" "$OUT/seen.$DB")" -ge 3 ] && ! grep -E "$theirs" "$OUT/seen.$DB" | grep -qv '|0 ' || fail "a student or parent reads the Library"
for x in "$DB" "$C"; do grep -vE "$theirs" "$OUT/seen.$x" > "$OUT/cmp.$x"; done
diff "$OUT/cmp.$DB" "$OUT/cmp.$C" > "$OUT/d" || { head -20 "$OUT/d"; fail "the new policies show other rows than the old ones"; }
some=$(grep -vc '|0 ' "$OUT/seen.$DB" || true); [ "$some" -gt 150 ] || fail "the comparison saw almost nothing ($some)"
psql -q -d postgres -c "drop database $C" >/dev/null
echo "82e. the new policies show $(cut -d'|' -f1 "$OUT/seen.$DB" | sort -u | wc -l) people the same rows as the old ones ($(wc -l < "$OUT/seen.$DB") person/table pairs, $some not empty)"

# 82f. Rollback restores the schema of the migration before; re-apply.
R=${DB}_rb
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 88 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "0088 does not apply"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the schema before 0088"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0088 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "82f. rollback restores the schema before 0088 exactly; re-apply works"
