# Library release: General Training, sets, files (0106–0110)

_29 December 2026. Branch `claude/library-general-training`. **Built and tested on this computer only. Nothing is applied, deployed or merged, and no paid call was made.** It is separate from the approved staging release (0083–0105 without 0093, app `073f224`), which it does not change and does not wait for._

## What it brings
| Step | Migration | What changes for people |
|---|---|---|
| L1 | 0106 General Training | A Reading test says which IELTS it is; the band follows |
| L2 | 0107 one check for homework | Nothing |
| L3 | 0108 answers when the teacher shows them | **All graded homework:** students no longer see the right answers at once |
| L4 | 0109 Library sets | Grammar, vocabulary, mixed, reading, listening, writing, speaking, A1–C2 and IELTS |
| L5 | 0110 Library files | Pictures, documents and recordings of sets |

### Answers (0108)
- After handing in, a student sees their own answers and their score, not the right answers and not which ones were wrong.
- After the deadline, or when every student has handed in, the mentor presses **Show the right answers**. Model answers are a second, separate button.
- Extending the deadline hides them again. Homework that was already closed when 0108 is applied counts as shown, so nobody loses what they could see.
- When a mentor returns work to be done again, the student sees which answers were right or wrong, never the right answers.
- **Until 0108 is applied, the approved release shows the whole key right after handing in.** That is also true at the pilot, unless L2 and L3 are brought in before it with their own approval.
- Unchanged: students' own practice with articles and podcasts, which shows right or wrong but never the key. Sets are never offered for practice.

## Conditions before the first step
1. The approved release has finished its last checkpoint, and staging is at 0105.
2. A **fresh, complete backup** of staging: database, storage, and its check on a second computer. A new one before L4 and before L5.
3. Both suites, both rehearsals and the walks pass again on the exact commit to be deployed.
4. The founder's go-ahead **for each step**.

## Order
The database goes before the app each time. `scripts/staging-release.sh` has no steps for these on purpose: they are added after the approved release is through, and tried on a restored copy first.

| Step | Do | Then check |
|---|---|---|
| L1–L3 | 0106, 0107, 0108, then the app of this branch **right after** | A Reading test without its course is refused. A student hands in: no right answers. After the deadline a mentor shows them |
| L4 | 0109 | Import `examples` without files, review, publish, set, hand in, mark by hand, hide |
| L5 | 0110 | The same with a picture, a PDF and a recording, on a real iPhone and a real Android phone |

Between the database and the app the old app keeps working, with three limits: a Reading test cannot be imported (0106), mentors have no button to show answers yet (0108), and sets are not visible (0109). So keep the time between them short. The new app needs all of 0106–0110: it is not deployed before 0110 unless the build comes from an earlier commit of this branch.

**Production:** only after the pilot is stable, the same steps with their own backup and go-ahead.

## Way back
The older app first, then the newest migration first. Every file in `supabase/rollback/` restores the functions, tables and rules of the version before exactly; the tests compare them.

| Migration | It refuses while | What stays |
|---|---|---|
| 0110 | a set or its homework uses files. With `set jamy.sets_exported = 'yes'` it goes on: the files stay stored but closed until 0110 is applied again | all homework, answers and marks |
| 0109 | there are sets. After exporting them, the same setting | homework keeps its own copy, key and marks |
| 0108 | – ; **students see the whole key again** | everything |
| 0107 | – | everything |
| 0106 | see `docs/LIBRARY-IMPORT.md` | everything |

The first and mildest way back is **hiding** a set: nothing new can be set with it, and homework goes on.

## Library files that already exist
| Files | Change needed |
|---|---|
| Articles, podcasts, Listening tests | **None** |
| Reading tests, Academic | One line: `"course": "ielts_academic"`. Nothing else |
| Reading tests, General Training | `"course": "ielts_general"`, and Sections 1 and 2 as `texts` in place of `passage` (`docs/LIBRARY-IMPORT.md`) |

The line is needed only from 0106 on. The importer of the approved release (0094) does not know it and refuses it, so **before 0106 import Reading files without the line, from 0106 on with it.** Tests imported before count as Academic: a General Training test among them must be corrected before it is published.

## Limits
- A set's recording comes as a file. Making one from its script inside Jamy, as for whole tests, is not built for sets. It would also be a paid call.
- Maps and pictures inside whole Reading and Listening tests are not built. A single section with a map is a `listening_section`.
- Mentors cannot edit a Library set or save it as their own copy.
- Files that no set uses any more are deleted when a set is corrected or a draft is deleted. A file from an import that failed halfway stays; it is private and is used again when the import is repeated.
