-- TEMPLATE, the way back: new jobs use the release before. Nothing is
-- deleted: results marked with the new release keep its name. Put the old
-- app back only when no waiting job is pinned to the new release.
update public.assessment_engines set is_current = false where version = '__VERSION__';
update public.assessment_engines set is_current = true where version = '__BEFORE__';
