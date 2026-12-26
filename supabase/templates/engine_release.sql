-- TEMPLATE, not a migration. When a candidate has passed calibration
-- (docs/P0-LAUNCH-PLAN.md, "Switching AI marking on"), copy it to the next
-- number in supabase/migrations/ and fill in the three names. Deploy the app
-- that has the release FIRST: until then new jobs would only wait.
-- Every new job is pinned to this release. Jobs and results that exist keep
-- theirs, and mentors go on approving every result.
-- tests/ts/assessment.db.e2e.mjs runs these very statements.
update public.assessment_engines set is_current = false where is_current;
insert into public.assessment_engines (version, rubric_set, scoring_policy, is_current)
  values ('__VERSION__', '__RUBRICS__', '__SCORING__', true);
