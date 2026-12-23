# Bug: homework loses custom marks, recording limits and task types

**Status:** fixed in migration `0080` (written and tested, **not applied** to staging or production). Until it is applied the bug is live.

## What happens
A teacher sets "20 marks" on an essay, "45 seconds" on a spoken question, or a task type. The editor sends them, the save succeeds, and they are gone: the homework uses 10 marks, 120 seconds and a guessed task type. Nobody sees an error.

## Cause
`create_custom_assignment` (0017, patched in 0079) rebuilds each question from a fixed list of fields: `id, type, prompt, group, options, max_words, select`. `marks`, `max_seconds` (0060, 0078) and `task` (step 1) were added to the editor and the scoring later, but not to that list. Library tests use another function and are not affected.

## Effect
- **Scores:** every written or spoken question weighs 10 marks in the final percentage, whatever the teacher chose.
- **Recordings:** students can record for up to 120 seconds.
- **Task types:** step 1 stored a copy as a tag in `options`, which the list keeps. That workaround is now read-only.

## Fix (0080, section 4)
- `create_custom_assignment` keeps `marks` and `task` on written and spoken questions, and `max_seconds` on spoken ones. Other unknown fields are still dropped.
- `app.check_questions` refuses marks outside 1–100 and a task type that does not fit the question. (`max_seconds` 15–300 was already checked.)
- Tests: SQL section 78a, and the signed-in browser test stores 20 marks and a task type.

## Existing homework
Not changed. The teacher's numbers were never stored, so they can't be recovered, and scores already given stay as they are. To use custom marks on old homework, create the assignment again.

To count homework that may be affected (read only):
```sql
select count(*) from assignments a, jsonb_array_elements(a.content->'questions') q
where a.library_item_id is null and q->>'type' in ('open', 'speak') and not q ? 'marks';
```
This also counts questions where the teacher left the default of 10.
