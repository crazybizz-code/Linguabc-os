-- Reads only. After 0098: homework handed in before it whose automatic score
-- would be different now (Russian answers, apostrophes, dashes). Nothing is
-- changed by itself: a mentor opens the work and corrects the score, so that
-- the history shows who did it. Only work marked by the key alone.
select c.name as centre, a.title, st.full_name as student, s.submitted_at::date as handed_in,
       s.score as saved, app.grade_answers(h.assignment_id, s.answers) as would_be, '/homework/' || h.id as page
  from public.submissions s
  join public.homework h on h.id = s.homework_id
  join public.assignments a on a.id = h.assignment_id
  join public.students st on st.id = s.student_id
  join public.centers c on c.id = s.center_id
 where s.status in ('submitted', 'reviewed') and s.reviewed_by is null and not app.needs_review(h.assignment_id)
   and s.score is distinct from app.grade_answers(h.assignment_id, s.answers)
 order by 1, 4;
