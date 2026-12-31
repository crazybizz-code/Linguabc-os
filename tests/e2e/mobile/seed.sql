-- Realistic, synthetic data for the phone walks (tests/e2e/mobile/README in
-- docs/MOBILE.md). LOCAL stack only, after assessment-qa.mjs has made the
-- centre and its six people. Long Uzbek and Russian names on purpose.
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;   -- no jobs, no messages, no coins from triggers
create temp table c on commit drop as
  select m.center_id cid, (select id from branches b where b.center_id=m.center_id limit 1) branch,
    (select id from courses x where x.center_id=m.center_id limit 1) course,
    max(m.id::text) filter (where m.role='mentor')::uuid mentor, max(m.id::text) filter (where m.role='owner')::uuid owner,
    max(m.id::text) filter (where m.role='admin')::uuid admin, max(m.id::text) filter (where m.role='academic_manager')::uuid am,
    max(m.id::text) filter (where m.role='student')::uuid student, max(m.id::text) filter (where m.role='parent')::uuid parent
  from memberships m join auth.users u on u.id=m.user_id where u.email in
    ('qa.owner@linguabc.test','qa.admin@linguabc.test','qa.am@linguabc.test','qa.mentor@linguabc.test','qa.student@linguabc.test','qa.parent@linguabc.test')
  group by m.center_id;
create temp table me on commit drop as select s.id from students s, c where s.membership_id=c.student;
update centers set name='MyFamily Edu Yunusobod filiali (QA)', payroll_enabled=true where id=(select cid from c);
update students set full_name='Abdurahmonov Muhammadaziz Shavkatjon o''g''li' where id=(select id from me);
insert into branches (center_id,name,address,phone) select cid, 'Mirzo Ulug''bek tumani filiali', 'Toshkent, Mirzo Ulug''bek ko''chasi 118-uy', '+998710000002' from c;
insert into rooms (center_id,branch_id,name,capacity) select cid, branch, x, 14 from c, unnest(array['Oxford','Cambridge','Harvard']) x;
insert into courses (center_id,name,code,level,default_monthly_fee) select cid, n, k, l::cefr_level, f from c, (values
 ('General English Upper-Intermediate','GE-B2','B2',650000),('IELTS Intensive 7.0+','IELTS7','C1',1200000),('Multilevel CEFR tayyorlov','ML-B1','B1',700000)) v(n,k,l,f);
create temp table extra on commit drop as select gen_random_uuid() uid, n, i from unnest(array['Xolmatova Dilnozaxon Abdulazizovna','Александра Константинопольская','To''xtasinov Jahongirmirzo']) with ordinality v(n,i);
insert into auth.users (id,aud,role,email) select uid,'authenticated','authenticated','qa.extra'||i||'@linguabc.test' from extra;
insert into profiles (id,full_name) select uid,n from extra on conflict do nothing;
insert into memberships (center_id,user_id,role,status,full_name,phone) select cid, uid, 'mentor','active', n, '+99890000010'||i from c, extra;
insert into groups (center_id,branch_id,course_id,mentor_id,name,capacity,start_date,status)
 select c.cid, c.branch, (select id from courses k where k.center_id=c.cid order by name offset i%4 limit 1),
  case when i<=3 then c.mentor else (select id from memberships m where m.center_id=c.cid and m.role='mentor' and m.id<>c.mentor order by full_name offset i%3 limit 1) end,
  (array['IELTS Intensive 7.0+ kechki guruh','General English B2 (Du-Cho-Ju 16:00)','Multilevel CEFR B1','Pre-IELTS yakshanba','Kids English A1','IELTS Foundation ertalabki','Speaking Club'])[i], 14, current_date-90, 'active'
 from c, generate_series(1,7) i;
insert into group_schedule_slots (center_id,group_id,weekday,start_time,end_time)
 select g.center_id,g.id,d,('08:00'::time+(n*interval '90 min'))::time,('09:20'::time+(n*interval '90 min'))::time from
 (select *,row_number() over (order by created_at,name)::int n from groups where center_id=(select cid from c)) g, unnest(array[1,3,5]) d
 where not exists (select 1 from group_schedule_slots x where x.group_id=g.id);
insert into students (center_id,branch_id,full_name,phone,status,joined_on)
 select cid,branch,(array['Rahmonqulova','Abdullayev','Yo''ldosheva','Mirzaahmedov','Sharipova','Константинова','Ergashev','G''ulomjonova'])[1+i%8]||' '||
  (array['Shahzodabonu','Jasurbek','Madinaxon','Otabek','Екатерина','Sardorbek','Nilufar'])[1+i%7]||' '||(array['Botirovna','Alisher o''g''li','Rustam qizi','Bahodirovich','Olimjon qizi'])[1+i%5],
  '+9989911'||lpad(i::text,5,'0'),(case when i%17=0 then 'paused' else 'active' end)::student_status,current_date-i from c, generate_series(1,48) i;
insert into guardians (center_id,student_id,full_name,phone,relationship,is_primary)
 select s.center_id,s.id,'Rahmonqulov Botirjon Abdusattorovich','+9989922'||lpad((row_number() over ())::text,5,'0'),'father',true from students s where s.center_id=(select cid from c) and not exists (select 1 from guardians g where g.student_id=s.id);
insert into enrollments (center_id,student_id,group_id,status,start_date,monthly_fee,due_day)
 select s.center_id,s.id,(select id from groups g where g.center_id=s.center_id order by name offset s.n%7 limit 1),'active',current_date-80,(array[650000,700000,1200000])[1+s.n%3],5
 from (select *,row_number() over (order by phone)::int n from students where center_id=(select cid from c) and id<>(select id from me)) s;
insert into enrollments (center_id,student_id,group_id,status,start_date,monthly_fee,due_day)
 select cid,(select id from me),(select id from groups where name='IELTS Intensive 7.0+ kechki guruh' and center_id=cid),'active',current_date-80,1200000,5 from c;
insert into lessons (center_id,group_id,mentor_id,starts_at,ends_at,status,topic)
 select g.center_id,g.id,g.mentor_id,t,t+interval '80 min',(case when t<now() then 'held' else 'scheduled' end)::lesson_status,'Writing Task 2: causes and solutions'
 from (select *,row_number() over (order by name)::int n from groups where center_id=(select cid from c)) g,
  lateral (select ((current_date+d)+time '03:00'+(g.n*interval '90 min')) at time zone 'UTC' t from generate_series(-35,14) d where extract(isodow from current_date+d) in (1,3,5)) x
 where not exists (select 1 from lessons l where l.group_id=g.id and l.starts_at=x.t) on conflict do nothing;
insert into attendance_records (center_id,lesson_id,student_id,status,marked_by)
 select l.center_id,l.id,e.student_id,(array['present','present','present','late','present','absent','excused'])[1+abs(hashtext(l.id::text||e.id::text))%7]::attendance_status,l.mentor_id
 from lessons l join enrollments e on e.group_id=l.group_id where l.center_id=(select cid from c) and l.status='held' and l.mentor_id is not null on conflict do nothing;
insert into invoices (center_id,student_id,enrollment_id,period,amount,due_date,kind)
 select e.center_id,e.student_id,e.id,p,e.monthly_fee,p+4,'monthly' from enrollments e, unnest(array[date_trunc('month',current_date)::date,(date_trunc('month',current_date)-interval '1 month')::date,(date_trunc('month',current_date)-interval '2 month')::date]) p
 where e.center_id=(select cid from c) on conflict do nothing;
insert into payments (center_id,student_id,invoice_id,kind,amount,method,receipt_no,received_by,paid_at)
 select i.center_id,i.student_id,i.id,'payment',case when h%5=0 then i.amount/2 else i.amount end,(array['cash','card','bank_transfer'])[1+h%3]::payment_method,'QA-'||n,(select admin from c),i.due_date
 from (select i.*,abs(hashtext(i.id::text)) h,row_number() over () n from invoices i where center_id=(select cid from c)) i where h%4<>0;
insert into expenses (center_id,spent_on,category,amount,description,created_by) select cid,current_date-i*9,(array['rent','utilities','marketing','supplies'])[1+i%4],(i+1)*1750000,'Yunusobod filiali uchun oylik to''lov, shartnoma № 2026/'||i,owner from c, generate_series(0,9) i;
insert into leads (center_id,branch_id,full_name,phone,contact_name,source,stage,lost_reason,course_id,next_follow_up_on,created_at)
 select cid,branch,'Mahmudjonova Gulchehraxon '||i,'+9989933'||lpad(i::text,5,'0'),'Onasi Mahmudjonova Zulfiya',(array['instagram','telegram','referral','walk_in','website'])[1+i%5]::lead_source,
  (array['new','contacted','trial_booked','trial_attended','lost'])[1+i%5]::lead_stage,case when i%5=4 then 'chose_competitor'::lead_lost_reason end,course,current_date+(i%7)-3,now()-i*interval '2 day' from c, generate_series(1,26) i;
insert into pay_rules (center_id,member_id,kind,base,percent,starts_on,created_by) select c.cid,m.id,'fee_share',1500000,40,date_trunc('month',current_date-60)::date,c.owner from c join memberships m on m.center_id=c.cid and m.role='mentor';
insert into assignments (center_id,title,skill,level,source,content,status,created_by,approved_by,approved_at,course)
 select cid,(array['IELTS Reading: The history of irrigation in Central Asia','Listening Section 3: a university tutorial','Writing Task 2: technology and education','Vocabulary: collocations with make and do'])[i],(array['reading','listening','writing','vocabulary'])[i]::skill,'B2','upload',
 '{"groups":[],"questions":[{"id":"q1","type":"mc","prompt":"What does the writer say about canals built before the nineteenth century?","options":["They were abandoned","They were extended by local communities","They were never finished"]}]}',(case when i=4 then 'pending_approval' else 'approved' end)::assignment_status,mentor,case when i<4 then am end,case when i<4 then now() end,'ielts_academic' from c, generate_series(1,4) i;
insert into homework (center_id,assignment_id,group_id,assigned_by,assigned_at,due_at)
 select a.center_id,a.id,g.id,(select mentor from c),now()-interval '6 day',now()+((g.n-3)*interval '1 day') from assignments a, (select id,row_number() over (order by name)::int n from groups where center_id=(select cid from c) and mentor_id=(select mentor from c)) g
 where a.center_id=(select cid from c) and a.status='approved' and a.source='upload' and a.title<>'Untitled assignment';
insert into submissions (center_id,homework_id,student_id,status,answers,score,feedback,submitted_at,reviewed_by,reviewed_at)
 select h.center_id,h.id,e.student_id,(array['submitted','reviewed','reviewed'])[1+x%3]::submission_status,'{"q1":1}',case when x%3>0 then 55+x%45 end,case when x%3>0 then 'Good structure. Watch the articles before countable nouns.' end,now()-interval '2 day',case when x%3>0 then h.assigned_by end,case when x%3>0 then now()-interval '1 day' end
 from homework h join enrollments e on e.group_id=h.group_id, lateral (select abs(hashtext(h.id::text||e.id::text)) x) y where h.center_id=(select cid from c) and x%5<>0 on conflict do nothing;
insert into mock_sessions (id,center_id,group_id,name,scheduled_at,examiner_id,status)
 select gen_random_uuid(),g.center_id,g.id,'IELTS Academic mock №'||k||' (to''liq test)',now()+(k-3)*interval '9 day',(select mentor from c),(case when k<3 then 'completed' else 'scheduled' end)::mock_status from groups g, generate_series(1,3) k where g.center_id=(select cid from c) and g.mentor_id=(select mentor from c);
insert into mock_results (center_id,mock_session_id,student_id,status,reading_band,listening_band,writing_band,speaking_band,released_at)
 select m.center_id,m.id,e.student_id,(case when m.status='completed' then 'completed' else 'pending' end)::mock_result_status,b,b+0.5,b-0.5,b,case when m.status='completed' then now()-interval '3 day' end
 from mock_sessions m join enrollments e on e.group_id=m.group_id, lateral (select case when m.status='completed' then 5+(abs(hashtext(m.id::text||e.id::text))%6)/2.0 end b) z where m.center_id=(select cid from c) on conflict do nothing;
insert into coin_ledger (center_id,student_id,amount,kind,note,created_by) select e.center_id,e.student_id,10+k*5,'manual','Darsda faol qatnashgani uchun rahmat',(select admin from c) from enrollments e, generate_series(1,3) k where e.center_id=(select cid from c);
insert into announcements (center_id,body,created_by,recipients,created_at) select cid,'Hurmatli ota-onalar! Yangi yil munosabati bilan 1-3 yanvar kunlari darslar bo''lmaydi. '||i,admin,48,now()-i*interval '3 day' from c, generate_series(1,6) i;
insert into notifications (center_id,recipient_id,channel,status,title,body,data,sent_at,created_at)
 select c.cid,r,'in_app','sent','New homework','IELTS Reading: The history of irrigation in Central Asia, due 03 Jan 23:59.','{"due":"2027-01-03T18:59:00+00:00","kind":"homework_new","title":"IELTS Reading: The history of irrigation in Central Asia"}',now(),now()-i*interval '5 hour' from c, unnest(array[c.student,c.parent,c.mentor,c.admin,c.am]) r, generate_series(1,12) i;
insert into learning_units (center_id,group_id,title,note,position,published_at,created_by) select g.center_id,g.id,'Unit '||k||': Cause and effect essays with linking words','Read before Wednesday',k,now(),(select mentor from c) from groups g, generate_series(1,5) k where g.center_id=(select cid from c) and g.mentor_id=(select mentor from c);
insert into learning_materials (center_id,unit_id,kind,title,position,url,created_by) select u.center_id,u.id,'link','British Council: writing a strong thesis statement',1,'https://learnenglish.britishcouncil.org/skills/writing',u.created_by from learning_units u where u.center_id=(select cid from c);
insert into student_comments (center_id,student_id,author_id,body) select cid,(select id from me),mentor,'Speaking is much more confident now. Needs to widen vocabulary for Task 1 charts.' from c;
insert into chat_threads (center_id,kind,group_id) select g.center_id,'group',g.id from groups g where g.center_id=(select cid from c) on conflict do nothing;
insert into chat_messages (center_id,thread_id,sender_id,sender_name,sender_role,body,created_at)
 select t.center_id,t.id,case when k%2=0 then c.mentor else c.student end,case when k%2=0 then 'QA Mentor' else 'Muhammadaziz' end,(case when k%2=0 then 'mentor' else 'student' end)::member_role,
 (array['Assalomu alaykum, ertangi darsga qaysi mavzuni tayyorlab kelishimiz kerak?','Please read https://learnenglish.britishcouncil.org/skills/reading/b2-reading/a-very-long-link-that-does-not-break-by-itself and write 250 words.','Rahmat, ustoz!','See you on Monday.'])[1+k%4],now()-(40-k)*interval '1 hour'
 from chat_threads t, c, generate_series(1,30) k where t.center_id=c.cid and not exists (select 1 from chat_messages m where m.thread_id=t.id) order by t.id,k;
update chat_threads t set last_seq=(select max(seq) from chat_messages m where m.thread_id=t.id),last_message_at=now() where center_id=(select cid from c) and exists (select 1 from chat_messages m where m.thread_id=t.id);
commit;
select (select count(*) from students) students,(select count(*) from invoices) invoices,(select count(*) from attendance_records) attendance,(select count(*) from submissions) submissions,(select count(*) from mock_results) mocks,(select count(*) from chat_messages) chat;
