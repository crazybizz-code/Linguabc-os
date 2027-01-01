#!/usr/bin/env bash
# 0084: learning materials. Runs on its own copy of the database section 10
# left behind ($DB): roles, enrolment, tenants, storage, notices, then the
# rollback.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0084 behaviour"
\set QUIET on
\o /dev/null
\set as_owner    'reset role; select tests.login(''a1''); select set_active_membership((select id from public.memberships where user_id = ''00000000-0000-0000-0000-0000000000a1'' and role = ''owner'')); set role authenticated;'
\set as_admin    'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_parent   'reset role; select tests.login(''a6''); set role authenticated;'
\set as_student2 'reset role; select tests.login(''a7''); set role authenticated;'
\set as_mentor2  'reset role; select tests.login(''a8''); set role authenticated;'
\set as_ownerB   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set as_super    'reset role; select tests.login('''');'
:as_super
select id as g1, center_id as ca from groups where name = 'AI group' \gset
select id as g2 from groups where name = 'Econ One' \gset
select id as g3 from groups where name = 'B2 Clash' \gset
select id as cb from centers where slug = 'beta' \gset
select id as gb from groups where center_id = :'cb' limit 1 \gset
select id as st1, membership_id as m_st1 from students where full_name = 'Aziz Karimov' and membership_id is not null \gset
select id as st2, membership_id as m_st2 from students where full_name = 'Dilnoza Rahimova' and membership_id is not null \gset
select count(*) as active_n from enrollments where group_id = :'g1' and status = 'active' \gset
insert into library_items (id, kind, title, skill, status) values ('t84', 'article', 'Coral reefs', 'reading', 'published'), ('t84d', 'article', 'A draft', 'reading', 'draft');

\echo '84a. addresses: https only'
select tests.assert(app.is_https_url('https://meet.google.com/abc-defg-hij?authuser=1#x') and app.is_https_url('https://telemost.yandex.ru/j/123')
  and app.is_https_url('https://us05web.zoom.us/j/8?pwd=a%20b') and app.is_https_url('https://xn--80ak6aa92e.xn--p1ai:8443/'), 'real links');
select tests.assert(not app.is_https_url(x), 'refused: ' || x) from unnest(array['javascript:alert(1)', 'http://a.uz', 'https:/a.uz', 'https://a', 'https://u:p@a.uz/',
  'https://a.uz@evil.uz/', ' https://a.uz', E'https://a.uz/\njavascript:x', 'https://a.uz/ b', 'https://a.uz/"x', 'https://a.uz/<x>', 'data:text/html,x', '//a.uz', 'https://-a.uz',
  'https://a.uz/' || repeat('x', 2000)]) x;
select tests.assert(not app.is_https_url(null), 'null');

\echo '84b. a mentor builds a unit; students see it once it is published and are told once'
:as_mentor
select save_learning_unit(:'g1', null, ' Unit 1: Travel ', 'Read first') as u1 \gset
select save_learning_unit(:'g1', null, 'Unit 2') as u2 \gset
select tests.expect_fail(format('select publish_learning_unit(%L, true)', :'u1'), 'at least one material');
select save_learning_material(:'u1', null, 'link', 'Video', 'https://youtu.be/x1') as m_link \gset
select save_learning_material(:'u1', null, 'note', 'Words', null, 'journey, trip') as m_note \gset
select save_learning_material(:'u1', null, 'library', '', null, null, 't84') as m_lib \gset
select tests.assert((select title = 'Coral reefs' from learning_materials where id = :'m_lib'), 'a library item brings its title');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'link', 'X', 'javascript:alert(1)')$$, :'u1'), 'https://');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'library', 'X', null, null, 't84d')$$, :'u1'), 'not found');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'video', 'X')$$, :'u1'), 'what to add');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'note', 'X', null, ' ')$$, :'u1'), 'Write the text');
select tests.expect_fail(format($$insert into learning_units (center_id, group_id, title, position, created_by) values (%L, %L, 'Direct', 9, %L)$$, :'ca', :'g1', :'m_st1'), 'permission denied');
:as_student
select tests.expect_count(format('select * from learning_units where group_id = %L', :'g1'), 0);
select tests.expect_count(format('select * from learning_materials where unit_id = %L', :'u1'), 0);
select tests.expect_fail(format('select set_material_done(%L, true)', :'m_link'), 'forbidden');
select tests.expect_count($$select * from library_items where id = 't84'$$, 0);
:as_mentor
select publish_learning_unit(:'u1', true);
select publish_learning_unit(:'u1', true);
select publish_learning_unit(:'u1', false);
select publish_learning_unit(:'u1', true);
select save_learning_unit(:'g1', :'u1', 'Unit 1: Travelling', null);
select save_learning_material(null, :'m_link', null, 'Video: airports', 'https://youtu.be/x2');
:as_super
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'materials_new' and data->>'unit_id' = %L and recipient_id in (%L, %L)$$, :'u1', :'m_st1', :'m_st2'), 2);
select tests.assert(not exists (select 1 from notifications n join memberships m on m.id = n.recipient_id where n.data->>'kind' = 'materials_new' and m.role <> 'student'), 'only students');
:as_student
select tests.expect_count(format('select * from learning_units where group_id = %L', :'g1'), 1);
select tests.assert((select url = 'https://youtu.be/x2' and title = 'Video: airports' and kind = 'link' from learning_materials where id = :'m_link'), 'the edit is seen');
select tests.assert((select title = 'Coral reefs' from library_items where id = 't84'), 'an article of the Library is read once it is in the course');
:as_parent
select tests.expect_count($$select * from library_items where id = 't84'$$, 0);
:as_student

\echo '84c. done marks, and who sees them'
select set_material_done(:'m_link', true); select set_material_done(:'m_link', true); select set_material_done(:'m_note', true); select set_material_done(:'m_note', false);
select tests.assert((select done = 1 and total = 3 from material_counts(:'st1')), 'own count');
select tests.expect_fail(format('select * from material_counts(%L)', :'st2'), 'forbidden');
select tests.expect_fail(format('select group_material_progress(%L)', :'g1'), 'forbidden');
select tests.expect_fail(format($$insert into learning_progress (center_id, material_id, student_id) values (%L, %L, %L)$$, :'ca', :'m_note', :'st1'), 'permission denied');
:as_student2
select tests.expect_count('select * from learning_progress', 0);
:as_parent
select tests.assert((select done = 1 and total = 3 from material_counts(:'st1')), 'the parent sees the count');
select tests.expect_count('select * from learning_units', 0);
select tests.expect_count('select * from learning_materials', 0);
select tests.expect_fail(format('select set_material_done(%L, true)', :'m_note'), 'forbidden');
:as_mentor
select tests.assert((select (p->>'total')::int = 3 and jsonb_array_length(p->'students') = :active_n
  and (select (s->>'done')::int = 1 and (s->'units'->>:'u1')::int = 1 from jsonb_array_elements(p->'students') s where s->>'id' = :'st1') from group_material_progress(:'g1') p), 'the mentor sees each student');

\echo '84d. wrong roles, other mentors, other centres, nobody'
:as_owner
select tests.expect_count(format('select * from learning_units where group_id = %L', :'g1'), 2);
select tests.assert(group_material_progress(:'g1') is not null, 'owner reads');
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Owner unit')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select publish_learning_unit(%L, false)$$, :'u1'), 'forbidden');
:as_admin
select tests.expect_count(format('select * from learning_units where group_id = %L', :'g1'), 2);
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Admin unit')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'note', 'X', null, 'x')$$, :'u1'), 'forbidden');
select tests.expect_fail(format($$select delete_learning_unit(%L)$$, :'u1'), 'forbidden');
select tests.expect_fail(format($$select delete_learning_material(%L)$$, :'m_note'), 'forbidden');
select tests.expect_fail(format($$select move_learning_unit(%L, true)$$, :'u2'), 'forbidden');
select tests.expect_fail(format($$select move_learning_material(%L, true)$$, :'m_note'), 'forbidden');
select tests.expect_fail(format($$select copy_learning_unit(%L, %L)$$, :'u1', :'g2'), 'forbidden');
:as_mentor2
select tests.expect_count(format('select * from learning_units where group_id = %L', :'g1'), 0);
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Not mine')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select save_learning_material(null, %L, null, 'X', 'https://a.uz')$$, :'m_link'), 'forbidden');
select tests.expect_fail(format('select group_material_progress(%L)', :'g1'), 'forbidden');
select tests.expect_fail(format('select copy_learning_unit(%L, %L)', :'u1', :'g3'), 'forbidden');
:as_ownerB
select tests.expect_count('select * from learning_units', 0);
select tests.expect_count('select * from learning_materials', 0);
select tests.expect_count('select * from learning_progress', 0);
select tests.expect_fail(format('select group_material_progress(%L)', :'g1'), 'forbidden');
select tests.expect_fail(format('select * from material_counts(%L)', :'st1'), 'forbidden');
:as_student
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Student unit')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select publish_learning_unit(%L, true)$$, :'u2'), 'forbidden');
:as_anon
select tests.expect_fail('select * from learning_units', 'permission denied');
select tests.expect_fail('select * from learning_materials', 'permission denied');
select tests.expect_fail('select * from learning_progress', 'permission denied');
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Nobody')$$, :'g1'), 'permission denied');
select tests.expect_fail(format($$select set_material_done(%L, true)$$, :'m_note'), 'permission denied');
-- a signed-in person with no membership
reset role; select tests.login('99'); set role authenticated;
select tests.expect_count('select * from learning_units', 0);
select tests.expect_fail(format($$select save_learning_unit(%L, null, 'Nobody')$$, :'g1'), 'forbidden');

\echo '84e. order, copy and delete'
:as_acad
select tests.assert((select array_agg(id order by position) = array[:'u1', :'u2']::uuid[] from learning_units where group_id = :'g1'), 'order');
select move_learning_unit(:'u2', true); select move_learning_unit(:'u2', true);
select tests.assert((select array_agg(id order by position) = array[:'u2', :'u1']::uuid[] from learning_units where group_id = :'g1'), 'moved up, once');
select move_learning_material(:'m_link', false);
select tests.assert((select array_agg(id order by position) = array[:'m_note', :'m_link', :'m_lib']::uuid[] from learning_materials where unit_id = :'u1'), 'materials move too');

\echo '84f. files: private, by group, shared by a copy'
select :'ca' || '/' || :'g1' || '/11111111-1111-4111-8111-111111111111.pdf' as f1, :'ca' || '/' || :'g3' || '/22222222-2222-4222-8222-222222222222.pdf' as f3,
       :'cb' || '/' || :'g1' || '/33333333-3333-4333-8333-333333333333.pdf' as fx \gset
:as_mentor
insert into storage.objects (bucket_id, name) values ('learning-materials', :'f1');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('learning-materials', %L)$$, :'f3'), 'row-level security');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('learning-materials', %L)$$, :'fx'), 'row-level security');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('learning-materials', %L)$$, replace(:'f1', '.pdf', '.html')), 'row-level security');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('learning-materials', %L)$$, '../' || :'f1'), 'row-level security');
select tests.expect_fail(format($$select save_learning_material(%L, null, 'file', 'F', null, null, null, %L)$$, :'u1', replace(:'f1', '1.pdf', '2.pdf')), 'Upload it again');
select save_learning_material(:'u1', null, 'file', 'Handout', null, null, null, :'f1', 'handout.pdf') as m_file \gset
select tests.expect_fail(format($$select save_learning_material(%L, null, 'file', 'F', null, null, null, %L)$$, :'u2', :'f3'), 'Upload it again');
select copy_learning_unit(:'u1', :'g2') as u3 \gset
select tests.assert((select published_at is null and group_id = :'g2' from learning_units where id = :'u3'), 'the copy is a draft');
select tests.expect_count(format('select * from learning_materials where unit_id = %L', :'u3'), 4);
select tests.expect_fail(format('select copy_learning_unit(%L, %L)', :'u1', :'g3'), 'forbidden');
:as_acad
select tests.expect_fail(format('select copy_learning_unit(%L, %L)', :'u1', :'gb'), 'forbidden');
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 1);
:as_student
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 1);
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('learning-materials', %L)$$, replace(:'f1', '1.pdf', '3.pdf')), 'row-level security');
delete from storage.objects where name = :'f1';
:as_mentor2
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 0);
:as_ownerB
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 0);
:as_parent
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 0);
:as_mentor
delete from storage.objects where name = :'f1';
select publish_learning_unit(:'u1', false);
:as_student
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 0);
:as_mentor
select tests.assert(delete_learning_unit(:'u1') = '{}', 'the copy still uses the file');
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 1);
select id as m_file3 from learning_materials where unit_id = :'u3' and kind = 'file' \gset
select tests.assert(delete_learning_material(:'m_file3') = array[:'f1'], 'now nothing uses it');
delete from storage.objects where name = :'f1';
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'f1'), 0);

\echo '84g. a student who left the group'
select save_learning_material(:'u2', null, 'note', 'N', null, 'text') as m_u2 \gset
select publish_learning_unit(:'u2', true);
:as_student2
select tests.expect_count(format('select * from learning_units where id = %L', :'u2'), 1);
select set_material_done(:'m_u2', true);
:as_super
update enrollments set status = 'dropped' where student_id = :'st2' and group_id = :'g1';
:as_student2
select tests.expect_count(format('select * from learning_units where id = %L', :'u2'), 0);
select tests.expect_count(format('select * from learning_materials where id = %L', :'m_u2'), 0);
select tests.expect_fail(format('select set_material_done(%L, false)', :'m_u2'), 'forbidden');
:as_super
SQL

# 84h. Rollback to 0083 (without the later migrations) and re-apply.
R=${DB}_rb84
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 84 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0084_learning_materials
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0084 does not apply"; }
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the previous schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0084 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "84h. rollback restores the schema before 0084 exactly; re-apply works"
