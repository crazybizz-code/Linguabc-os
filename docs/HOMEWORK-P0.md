# Homework: the five P0 batches

The living matrix. **PASS** = the whole path was walked in a browser on the local stack and is covered by a kept test. **FAIL** = missing or wrong today. **BLOCKED** = built, but it waits for something outside the code (named in the row). A row is never removed; it only changes its status.

Approved by the founder on 28 December 2026. All five batches are mandatory. Branch `claude/lucid-dirac-r9vn8j`, on top of `19f8268` (0083–0092, 0094–0097). Nothing here is merged, deployed or applied to staging or production.

## Batches

| Batch | State | Migration | Tests |
|---|---|---|---|
| 1. Right marking and a guarded answer bank | **PASS** | 0098 | `49g_homework_correct.sh`, `homework-correct.test.mjs`, `e2e/homework/batch1.mjs` |
| 2. Mentors' daily work | FAIL (next) | | |
| 3. Pictures, files, own audio | FAIL | | |
| 4. All of IELTS as homework | FAIL | | |
| 5. General English, A1–C2 | FAIL | | |

## Batch 1

| Requirement | Status | Note |
|---|---|---|
| Options shown whole ("15 minutes", "I am a student") | PASS | |
| Empty options don't move the answer | PASS | Also: taking an entry out of a shared list, and empty or repeated options in an AI draft (both found on the way). The database refuses an empty option too |
| Answers in English, Uzbek and Russian | PASS | `app.norm_answer`, the same in `src/lib/library/import.ts` |
| Straight and curly apostrophes, o‘ and oʻ, ё and е, long dashes | PASS | "its" is still not "it's" |
| No IELTS band for General English | PASS | `assignments.course`; the database drops or refuses the band whichever way it comes |
| The Library's answers only for approved work | PASS | Nobody in a centre reads the table. `library_item_key` gives one item at a time, to its academic manager and mentors, once Jamy has opened the Library for the centre (Platform → Centres) |
| A new centre does not get the answer bank | PASS | It can set 10 different items as homework and then sees those items' answers only |
| Work marked before 0098 | PASS | Not marked again by itself: `supabase/queries/homework-regrade.sql` lists the answers whose score would change |

## Batch 2

| Requirement | Status |
|---|---|
| Set homework for a group | PASS |
| For one student, for chosen students | FAIL |
| Edit, duplicate an assignment | FAIL |
| Drafts of assignments | FAIL |
| Change the deadline | FAIL |
| Withdraw homework | FAIL |
| Return for correction, hand in again | FAIL |
| Earlier submissions, results and history kept | FAIL |

## Batch 3

| Requirement | Status |
|---|---|
| Pictures, charts, tables, maps, process diagrams | FAIL (table, bar and line in the full Writing test only) |
| PDF and DOCX attachments | FAIL |
| The teacher's own audio | FAIL |
| Files private to the centre and the students it was set for | FAIL |
| Playing and recording on phones | FAIL (simulated only) |
| Everything by hand, without AI credits | FAIL (questions yes, listening no) |

## Batch 4

| Requirement | Status |
|---|---|
| Writing: full Task 1 + 2 | PASS |
| Writing: Academic Task 1, General Training letter, Task 2 alone, each with criteria and feedback | FAIL (one percentage and a band, no criteria) |
| Writing: Task 2 counts double | PASS |
| Speaking: Parts 1–3 | PASS |
| Speaking: one part, own questions and cue cards, criteria for that part, never called a full band | FAIL |
| Reading: full Academic and General Training as homework | FAIL |
| Reading: one passage or section | FAIL (written by hand only) |
| Listening: full 40 questions and Parts 1–4 as homework | FAIL |
| Full tests and sections straight from the Library, without a mock | FAIL |
| AI marking of writing and speaking | BLOCKED: 80 consented answers, 50 consented recordings and the gate (`docs/CALIBRATION.md`). Mentors mark |

## Batch 5

| Requirement | Status |
|---|---|
| Level (A1–C2), course and skill are three separate things | PASS (0098) |
| General English, IELTS Academic, IELTS General Training | PASS for the choice; the exercises are below |
| Multiple choice, gaps, matching, word formation, sentence correction | PASS by hand |
| Sentence transformation, translation of whole sentences | FAIL (5 words at most) |
| General speaking, paragraphs, emails with a scale for the level | FAIL (one percentage) |
| Mixed skills | FAIL |
| AI drafts follow the level: words, grammar, instructions, difficulty, answer length | FAIL |
| Marking and feedback by the level | FAIL |
| The whole path at each level, A1 to C2 | FAIL |

## Costs and results (all batches)

| Rule | Status |
|---|---|
| Questions with a key are marked in Postgres, no AI | PASS |
| One draft, set for many students | PASS |
| The same recording is not generated twice; the same answer is not assessed twice | PASS (0082, 0090) |
| Spending limits, a key per feature, limits per centre | PASS (0089–0092) |
| A mentor approves an AI result before the student sees it | PASS |
| A centre without AI has a full LMS | FAIL until batches 3 and 5 are done |

## Bringing it in

`scripts/staging-release.sh apply homework` runs 0098 after 0097, with its own go-ahead. The older app works with 0098, except that its Library page shows no answers and a mentor can't give a band to General English. The new app needs 0098. The way back is `supabase/rollback/0098_homework_correct.down.sql`: no row is lost, only the courses and who the Library was opened for. After 0098, open the Library for each centre that should see its answers; existing subscribers are opened by the migration.

Local walk: `tests/e2e/local-stack.sh up`, the app and `fake-ai.mjs` (see `docs/ASSESSMENT-E2E.md`), `assessment-qa.mjs` once (it makes the centre and the people), then `node tests/e2e/homework/batch1.mjs`.
