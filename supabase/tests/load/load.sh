#!/usr/bin/env bash
# Load test: a year of data for 50 centres of 200 students in a database of
# its own, then the heaviest real pages and functions under row level
# security, as the roles that open them. Not part of run.sh.
#
#   su postgres -c "DB=lt_load bash supabase/tests/load/load.sh"          # seed and run
#   su postgres -c "DB=lt_load KEEP=1 bash supabase/tests/load/load.sh"   # keep the database
#   su postgres -c "DB=lt_load STEP=run KEEP=1 bash .../load.sh"          # run again on a kept one
#
# CENTRES (50), CLIENTS (16), SECONDS_MIXED (20). Any latency over 200 ms in
# the one-at-a-time part is marked. Results: docs/LOAD-TEST.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${DB:-lt_load}; CENTRES=${CENTRES:-50}; CLIENTS=${CLIENTS:-16}; SECONDS_MIXED=${SECONDS_MIXED:-20}; STEP=${STEP:-all}
case "$DB" in lt_*) ;; *) echo "use a database name starting with lt_"; exit 1 ;; esac
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
q() { psql -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

if [ "$STEP" = all ]; then
  t0=$(date +%s)
  psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $DB" -c "create database $DB" >/dev/null
  for f in tests/00_supabase_stub.sql migrations/*.sql; do psql -q -1 -v ON_ERROR_STOP=1 -d "$DB" -f "$f" >/dev/null 2>&1; done
  q -v centres="$CENTRES" -f tests/load/seed.sql >/dev/null
  t1=$(date +%s); q -c "vacuum analyze" ; t2=$(date +%s)
  echo "seed $((t1 - t0)) s, vacuum analyze $((t2 - t1)) s, size $(q -c "select pg_size_pretty(pg_database_size('$DB'))")"
  q -c "select relname || ' ' || n_live_tup from pg_stat_user_tables where schemaname = 'public' and n_live_tup > 20000 order by n_live_tup desc" | paste -sd, | sed 's/,/, /g'
fi

# --- One script per page. as() signs the person in the way PostgREST does.
as() { # role name, expression for the user's number within the centre
  cat <<SQL
\set c random(1, $CENTRES)
\set n $2
begin;
select set_config('request.jwt.claims', json_build_object('sub', load.id('user-$1' || :c || '-' || :n), 'role', 'authenticated')::text, true);
set local role authenticated;
SQL
}
page() { cat > "$T/$1.sql"; echo "commit;" >> "$T/$1.sql"; }
j() { echo "select coalesce(json_agg(x), '[]') from ($1) x;"; }   # what PostgREST does with rows
C="load.id('centre' || :c)"; M="date_trunc('month', current_date)::date"

{ as owner 0
  j "select id, branch_id, status, attendance_pct, joined_on from student_overview where center_id = $C order by id limit 1000"
  j "select id, branch_id, mentor_id, capacity, student_count from group_overview where center_id = $C and status = 'active'"
  j "select status from mock_sessions where center_id = $C order by id limit 1000"
  j "select overall_band from mock_result_scores where center_id = $C and status = 'completed' order by id limit 1000"
  j "select a.id, a.title, a.detail, a.occurred_at, s.full_name from activities a left join students s on s.id = a.student_id where a.center_id = $C order by a.occurred_at desc limit 6"
  j "select amount, paid, balance, payment_status from invoice_balances where center_id = $C and period = $M order by id limit 1000"
  j "select count(*) from submissions where center_id = $C and status = 'submitted'"
} | page owner_dashboard
{ as admin 0
  j "select id, group_id, mentor_id, starts_at, status from lessons where center_id = $C and starts_at >= current_date and starts_at < current_date + 1 and status <> 'cancelled' order by starts_at"
  j "select id, name from group_overview where center_id = $C"
  j "select id, full_name, stage, next_follow_up_on from leads where center_id = $C and stage not in ('enrolled','lost') and next_follow_up_on <= current_date order by next_follow_up_on limit 6"
  j "select amount, paid, balance, payment_status from invoice_balances where center_id = $C and period = $M order by id limit 1000"
  j "select id, status, joined_on from student_overview where center_id = $C order by id limit 1000"
} | page admin_dashboard
{ as admin 0
  j "select * from student_overview where center_id = $C order by full_name, id limit 1000"
  j "select student_id, group_id from enrollments where center_id = $C and status = 'active' order by id limit 1000"
  j "select id, name, course_id, mentor_id, capacity, student_count from group_overview where center_id = $C and status = 'active' order by name"
  j "select id, student_id, payment_status from invoice_balances where center_id = $C order by id limit 1000"
  j "select id, student_id, payment_status from invoice_balances where center_id = $C order by id limit 1000 offset 1000"
} | page students_list
{ as admin 0; echo "\\set s random(0, 199)"
  S="load.id('student' || :c || '-' || :s)"
  j "select * from students where id = $S"
  j "select * from student_overview where id = $S"
  j "select a.id, a.status, l.starts_at, g.name from attendance_records a join lessons l on l.id = a.lesson_id join groups g on g.id = l.group_id where a.student_id = $S order by a.marked_at desc limit 60"
  j "select id, type, title, detail, occurred_at from activities where student_id = $S order by occurred_at desc limit 20"
  j "select * from mock_result_scores where student_id = $S and status = 'completed' order by updated_at desc limit 1"
  j "select * from invoice_balances where student_id = $S order by period desc"
  j "select id, kind, amount, method, receipt_no, paid_at, invoice_id from payments where student_id = $S order by paid_at desc"
} | page student_page
{ as admin 0
  j "select * from invoice_balances where center_id = $C and period = $M order by id limit 1000"
  j "select kind, amount from payments where center_id = $C and paid_at >= $M order by id limit 1000"
  j "select p.id, p.invoice_id, p.kind, p.amount, p.paid_at, p.receipt_no from payments p where p.invoice_id in (select id from invoices where center_id = $C and period = $M)"
  j "select g.student_id, g.full_name from guardians g where g.student_id in (select id from students where center_id = $C)"
} | page payments_desk
{ as admin 0
  j "select id, student_id, enrollment_id, period, due_date, amount, balance from invoice_balances where center_id = $C and payment_status <> 'void' and balance > 0 and due_date < current_date order by due_date, id limit 1000"
} | page debtors
{ as mentor "random(0, 9)"
  j "select id, name, student_count, next_lesson_at from group_overview where center_id = $C and status = 'active'"
  j "select s.homework_id, h.group_id from submissions s join homework h on h.id = s.homework_id where s.center_id = $C and s.status = 'submitted' order by s.id limit 1000"
  j "select id, status, student_id from attendance_records where center_id = $C and marked_at >= current_date - 7 order by id limit 1000"
  j "select id, starts_at, status from lessons where center_id = $C and starts_at >= current_date - 7 order by starts_at limit 200"
} | page mentor_home
{ as student "random(0, 199)"; cat "$T/none" 2>/dev/null || true
  S="load.id('student' || :c || '-' || :n)"
  j "select e.group_id, e.start_date, g.name from enrollments e join groups g on g.id = e.group_id where e.student_id = $S and e.status = 'active'"
  j "select a.id, a.status, a.marked_at, l.starts_at from attendance_records a join lessons l on l.id = a.lesson_id where a.student_id = $S order by a.marked_at desc limit 60"
  j "select s.status, s.submitted_at, a.title from submissions s join homework h on h.id = s.homework_id join assignments a on a.id = h.assignment_id where s.student_id = $S"
  j "select * from mock_result_scores where student_id = $S and status = 'completed' order by updated_at desc limit 2"
  j "select * from invoice_balances where student_id = $S order by period desc"
  j "select id, type, title, occurred_at from activities where student_id = $S order by occurred_at desc limit 8"
  j "select id, due_at from homework where center_id = $C order by due_at desc limit 60"
  j "select id, title, read_at from notifications order by created_at desc limit 20"
} | page student_portal
{ as parent "random(0, 199)"
  S="load.id('student' || :c || '-' || :n)"
  j "select id, full_name from students where center_id = $C"
  j "select a.id, a.status, a.marked_at, l.starts_at from attendance_records a join lessons l on l.id = a.lesson_id where a.student_id = $S order by a.marked_at desc limit 60"
  j "select s.status, s.submitted_at, s.score from submissions s where s.student_id = $S"
  j "select * from invoice_balances where student_id = $S order by period desc"
  j "select id, kind, amount, receipt_no, paid_at from payments where student_id = $S order by paid_at desc"
  j "select id, title, read_at from notifications order by created_at desc limit 20"
} | page parent_portal
rpc() { { as "$2" 0; echo "select $3;"; } | page "$1"; }
rpc center_report owner "center_report($C, $M, current_date)"
rpc retention_report owner "retention_report($C, current_date - 90, current_date)"
rpc group_economics owner "group_economics($C, $M, current_date)"
rpc mentor_kpis owner "mentor_kpis($C, $M, current_date)"
rpc cash_result owner "cash_operating_result($C, $M, current_date)"
rpc students_at_risk academic "count(*) from students_at_risk($C)"
rpc staff_activity academic "count(*) from staff_activity($C)"
{ as student "random(0, 199)"; echo "select * from group_coin_ranking(load.id('group' || :c || '-' || (:n % 20)));"; } | page coin_ranking
# writes
{ as admin 0; echo "\\set s random(0, 199)"; echo "\\set k random(0, 11)"
  echo "select count(*) from (select id from invoice_balances where student_id = load.id('student' || :c || '-' || :s) and balance >= 1000 limit 1) i, lateral record_payment(i.id, 1000, 'cash') p;"
} | page record_payment
{ as admin 0; echo "\\set g random(0, 19)"
  echo "select mark_attendance(load.id('today' || :c || '-' || :g), (select jsonb_agg(jsonb_build_object('student_id', student_id, 'status', 'present')) from enrollments where group_id = load.id('group' || :c || '-' || :g)));"
} | page mark_attendance
{ as student "random(0, 199)"
  echo "select save_submission(load.id('homework' || :c || '-' || (:n % 20) || '-0'), '{\"q1\":\"answer\",\"q2\":\"x\"}');"
} | page save_homework
cat > "$T/telegram_claim.sql" <<'SQL'
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select count(*) from tg_outbox_claim(25);
rollback;
SQL

q -c "alter database $DB set statement_timeout = '30s'"
echo "--- one at a time (${RUNS:-20} runs each after 2 to warm up)"
printf '%-20s %10s\n' page "avg ms"
for f in "$T"/*.sql; do
  n=$(basename "$f" .sql)
  pgbench -n -f "$f" -t 2 "$DB" >/dev/null 2>&1 || true
  out=$(pgbench -n -f "$f" -t "${RUNS:-20}" "$DB" 2>&1) || true
  if grep -q 'statement timeout' <<<"$out"; then printf '%-20s %10s\n' "$n" "over 30 s"; continue; fi
  if ! grep -q '^latency average' <<<"$out" || grep -qE 'failed transactions: [1-9]|aborted' <<<"$out"; then echo "$out" | tail -5; exit 1; fi
  ms=$(sed -n 's/^latency average = \([0-9.]*\) ms.*/\1/p' <<<"$out")
  printf '%-20s %10s%s\n' "$n" "$ms" "$(awk "BEGIN{if($ms>200)print \"   over 200 ms\"}")"
done

echo "--- mixed: $CLIENTS people at once for $SECONDS_MIXED s, no pause between pages"
w() { echo "-f $T/$1.sql@$2"; }
pgbench -n -c "$CLIENTS" -j 2 -T "$SECONDS_MIXED" \
  $(w student_portal 40) $(w parent_portal 20) $(w mentor_home 10) $(w mark_attendance 6) $(w save_homework 8) $(w admin_dashboard 4) $(w owner_dashboard 2) \
  $(w students_list 3) $(w student_page 6) $(w payments_desk 2) $(w debtors 1) $(w record_payment 4) $(w telegram_claim 1) $(w center_report 1) "$DB" 2>&1 |
  awk '/^SQL script [0-9]+:/{sub(".*/","",$4); sub(".sql","",$4); s=$4} /^ - latency average/{printf "%-20s %10s ms avg\n", s, $5; next} /^(tps|number of transactions actually|number of failed|latency average)/{print}'
[ "${KEEP:-0}" = 1 ] || psql -q -d postgres -c "drop database $DB" >/dev/null
