# Load test

Measured on 25 December 2026 with `supabase/tests/load/load.sh`, on migrations 0001-0082 and 0088.

**Result:** at 50 centres with a year of data, every page and function measured answers in under 130 ms on its own. Without 0088 the same data makes the student portal, owner dashboard, mentor home and student list pass 30 seconds. **0088 has to be live before centres of this size are.**

```bash
su postgres -c "DB=lt_load bash supabase/tests/load/load.sh"   # seed, run, drop: about 2 minutes
```

## Machine
4 virtual cores (Intel Xeon, 2.10 GHz), 16 GB of memory, no swap; PostgreSQL 16.16 with its default settings (128 MB `shared_buffers`, 4 MB `work_mem`). **Other jobs shared the machine**, builds and test suites among them, so the same page varied by up to a third between runs. pgbench ran on the same machine.

This is not Supabase: production is Postgres 17 on its own hardware. The numbers leave out the network, PostgREST, sign-in and the Next.js server. Read them as "which query is slow", not as what a person waits.

## Data
50 centres with 200 students each, 1.8 GB, seeded in 88 s.

| Table | Rows |
|---|---|
| attendance_records | 1,560,000 |
| notifications | 1,040,000 |
| activities | 784,700 |
| submissions | 520,000 |
| coin_ledger | 510,000 |
| telegram_outbox | 260,000 |
| lessons | 163,000 |
| invoices | 120,000 |
| payments | 109,546 |
| homework | 52,000 |
| mock_results | 40,000 |
| memberships | 20,650 |

## One at a time
Average ms, as the role that opens the page, under row level security. "Without 0088" is the same database after running its rollback. It has 2 runs per page instead of 20, so read it as an order of magnitude.

| Page or function | Without 0088 | With 0088 |
|---|---|---|
| admin_dashboard | 5,351 | 18.6 |
| cash_result | 46 | 31.9 |
| center_report | 1,214 | 90.6 |
| coin_ranking | 25 | 2.1 |
| debtors | 5,335 | 30.4 |
| group_economics | 2,478 | 86.0 |
| mark_attendance | 57 | 11.1 |
| mentor_home | over 30 s | 13.4 |
| mentor_kpis | 237 | 62.1 |
| owner_dashboard | over 30 s | 57.2 |
| parent_portal | 3,059 | 8.2 |
| payments_desk | 3,525 | 17.2 |
| record_payment | 35 | 5.2 |
| retention_report | 9 | 2.2 |
| save_homework | 11 | 1.9 |
| staff_activity | 126 | 9.1 |
| student_page | 963 | 9.8 |
| student_portal | over 30 s | 25.2 |
| students_at_risk | 4,023 | 127.9 |
| students_list | over 30 s | 112.7 |
| telegram_claim | 44 | 45.2 |

## Sixteen at once
16 connections for 20 s, each opening the next page with no pause. Real people pause, so this stands for far more than 16 users.

| | Without 0088 | With 0088 |
|---|---|---|
| Pages finished | 18 | 3,548 |
| Pages per second | 0.4 | 177 |
| Average latency | 38,271 ms | 90 ms |
| Failed | 0 | 0 |

With 0088, by page (ms): center_report 559, students_list 505, owner_dashboard 311, telegram_claim 197, debtors 126, student_portal 105, admin_dashboard 86, payments_desk 74, mentor_home 69, mark_attendance 58, student_page 44, parent_portal 34, record_payment 22, save_homework 11. The first three pass 200 ms here because 16 connections share 4 cores with pgbench and the other jobs.

## What was slow, and the fix in 0088
- **Row level security asked "may this person see this row?" once per row.** The policies now work out the person's centre, students and groups once per query and use an index. The helper functions no longer get planned again on every call.
- **Postgres compiled queries to machine code** (`jit`) because it expected far more rows than there are: 1.1 of the 1.2 seconds of `center_report`. Now off for the database.
- **Notifications** read the whole table (120 ms) to find one person's. They now use the index.
- **Students at risk** read each student's attendance many times over. Checked on all 50 centres: the same 11 rows as before.
- **Student list** opened every homework and activity row. The index now holds the columns it needs.
- Foreign keys without an index got one.

## Not measured
Listening audio and file uploads, AI marking, connection limits of the hosted plan, and more than 50 centres.
