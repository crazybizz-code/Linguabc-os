# Homework: the five P0 batches

The living matrix. **PASS** = the whole path was walked in a browser on the local stack and is covered by a kept test. **FAIL** = missing or wrong today. **BLOCKED** = built, but it waits for something outside the code (named in the row). A row is never removed; it only changes its status.

Approved by the founder on 28 December 2026. All five batches are mandatory. Branch `claude/lucid-dirac-r9vn8j`, on top of `19f8268` (0083–0092, 0094–0097). Nothing here is merged, deployed or applied to staging or production.

**29 December:** the seven P0 points before the release are in "Before the release" below; the order and the go/no-go list are in `docs/RELEASE-JANUARY-4.md`.

## Batches

| Batch | State | Migration | Tests |
|---|---|---|---|
| 1. Right marking and a guarded answer bank | **PASS** | 0098 | `49g_homework_correct.sh`, `homework-correct.test.mjs`, `e2e/homework/batch1.mjs` |
| 2. Mentors' daily work | **PASS** | 0099 | `49h_homework_workflow.sh`, `homework-workflow.test.mjs`, `e2e/homework/batch2.mjs` |
| 3. Pictures, files, own audio | **PASS** (real phones: BLOCKED) | 0100 | `49i_homework_materials.sh`, `homework-materials.test.mjs`, `e2e/homework/batch3.mjs` |
| 4. All of IELTS as homework | **PASS** | 0101 | `49j_homework_ielts.sh`, `homework-ielts.test.mjs`, `e2e/homework/batch4.mjs` |
| 5. General English, A1–C2 | **PASS** (AI marks: BLOCKED) | 0102 | `49k_homework_levels.sh`, `homework-levels.test.mjs`, `e2e/homework/batch5.mjs` |

## Before the release (founder, 29 December)

| Requirement | Status | Note |
|---|---|---|
| Writing Task 1: the AI gets the real chart, table, map or diagram | PASS with a stand-in; **BLOCKED** with the real provider | 0103. The picture goes with the task to a zero-retention model that takes pictures. It first writes down what it reads; the mentor sees that. The first real call needs a go-ahead |
| Chart missing or unreadable: no invented mark | PASS | The whole Task 1 goes to the mentor, with the reason. Enforced in the database too. Charts inside a PDF or DOCX always go to the mentor |
| Reading and Listening: right answers first, band as an estimate | PASS | 0104. "31/40 · ≈7.0", with "Estimated practice band, not an official IELTS result", for students, parents, staff, reports, notifications and Telegram. General Training also says that its conversion is an approximation |
| Mock player: whole Reading and Listening tests in the browser | PASS | `e2e/mock-qa.mjs`, 11 steps: 40 questions each, the clock, four recordings once each and in order, handing in, running out of time, going on after a reload, leaving, marks, what staff, student and parent see |
| MP3, M4A and WAV: playing and handing in | PASS in Chromium, desktop and phone size | `e2e/audio-qa.mjs`, 9 steps. Found and fixed: M4A uploads were refused in Chrome. Rare codecs that phones can't play are refused with a reason |
| The same on a real iPhone and a real Android phone | **BLOCKED** | A staging gate: `RELEASE-JANUARY-4.md`, "Real phones" |
| Abandoned uploads are cleaned safely | PASS; deleting is **off** | 0105. A file unused for 30 days is listed, waits 7 more, and is looked at once more before it goes. Anything that homework, drafts, answers, earlier attempts, results, materials or the Library name is kept. Jamy switches deleting on at `/platform` |
| Supervised AI beta for IELTS and CEFR marks | PASS with a stand-in; **BLOCKED** for use | 0103, off. Needs the privacy record, a passed and accepted check with the real provider, and Jamy's switch, for each centre and kind of work. A beta result can't be released automatically |
| AI marks and the mentor's corrections kept apart | PASS | Also by criterion, for calibration later. `supabase/queries` and `docs/CALIBRATION.md` |
| No claim of official accuracy | PASS | |
| All branches together; the whole database release rehearsed there and back | PASS locally | `e2e/rehearse-database.sh`, `rehearse_production.sh`. Found and fixed: 0105 did not apply on staging's or production's shape |

### Evidence, 29 December (local stack, stand-in AI and Telegram, no paid call)

| Check | Result |
|---|---|
| SQL suite, all migrations; and in production's shape (`PROD_SHAPE=1`) | exit 0; exit 0 |
| Unit tests, types, lint, build | 409 of 409; 0 errors; 0 errors (9 warnings); passes |
| `assessment-qa` | 46 of 46 |
| `homework/batch1` to `batch5` | 7, 9, 12, 17 and 36 steps, all pass |
| `mock-qa`, `audio-qa`, `beta-qa` | 11, 9 and 10 steps, all pass |
| `speaking-qa`, `library-qa` | 10 and 22, all pass |
| `portals-qa`, `recovery-qa`, `roles-qa` | 23, 17 and 20, all pass |
| `crm-audit` | 27 of 27 |
| Rehearsals: staging's shape, production's shape, refusals | pass |

This run also found: the parent's homework page could leave out a child's work when a group had many homeworks for other children (fixed); the mock clock showed 2:01 for a moment (fixed); the CRM audit failed before midday because it dated a payment at noon (the script, not the product).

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

| Requirement | Status | Note |
|---|---|---|
| Set homework for a group | PASS | Also asked of students who join later |
| For one student, for chosen students | PASS | From an assignment and from the Library. Others don't see it, are not told, and it is not counted as missed for them (risk, mentor figures, bot, weekly report, coins) |
| Edit an assignment | PASS | By its mentor until it is set, by an academic manager until a student has started; then "Save as a copy". An answer to an older version of the questions is refused |
| Duplicate, archive | PASS | A copy uses the same recording: it is not generated or paid for twice. Library items are not copied (Jamy's content) |
| Drafts of assignments | PASS | Also of Speaking and Writing tests. Only the author sees them; 50 at most. The button saves; nothing is saved by itself |
| Change the deadline and the note | PASS | Those who have not handed it in are told |
| Withdraw homework | PASS | Work handed in stays with its result; it cannot be undone, only set again |
| Return for correction, hand in again | PASS | Not for a timed test: set it again for that student. The same answers can't be handed in again, so the AI is not paid twice |
| Earlier submissions, results and history kept | PASS | `submission_attempts` can't be changed. AI results from before the return can't be released for the new answers |

Good to know:
- A student saw the right answers after handing in, so returning a set of only multiple-choice questions is not a new test of them. For that, set a copy with other questions.
- Recordings of returned attempts end after the same retention period as the others.

## Batch 3

| Requirement | Status | Note |
|---|---|---|
| Pictures, charts, tables, maps, process diagrams | PASS | A picture and a figure (table, bar, line, pie, steps of a process) on any question and on a shared list; pictures with the text. Maps are pictures. Also in Writing Task 1 |
| PDF and DOCX attachments | PASS | 10 files at most, 25 MB each. Checked by what is inside, not only by name |
| The teacher's own audio | PASS | MP3, M4A or WAV up to 50 MB, for listening homework. Ogg is refused: iPhones may not play it |
| Files private to the centre and the students it was set for | PASS | `app.can_open_homework_file`: the staff and mentors of the centre, and a student only through homework asked of them; a test's picture only once the test is open. Photos lose the place and phone stored inside them |
| Playing and recording on phones | PASS in a phone-sized Chromium; **BLOCKED** on real devices | The recording goes on after a lost connection or an old link. A take that could not be sent is kept and sent again. The screen stays on. Where the browser cannot record (inside Telegram, for example), the student adds a file from the phone's recorder. Somebody has to walk it on a real iPhone and a real Android phone before the pilot |
| Everything by hand, without AI credits | PASS | Walked in a centre whose AI plan has ended: no AI request was made |
| Homework saves itself | PASS | Found in the audit: text was lost on reload. Saved 3 seconds after a change, when the page is left, and again after a lost connection |

Good to know:
- Since 0103 the AI marker sees the picture of a Writing Task 1, or the mentor marks it ("Before the release").
- A file taken out of the editor is deleted if nothing else uses it. A file uploaded into an editor that was then closed without saving is found by the storage cleanup (0105).

## Batch 4

| Requirement | Status | Note |
|---|---|---|
| Writing: full Task 1 + 2 | PASS | 60 minutes. Task 2 counts double |
| Writing: Academic Task 1, General Training letter, Task 2 alone | PASS | 20 minutes for Task 1, 40 for Task 2. Each task has its own four criteria, band and feedback, also when both are set |
| Speaking: Parts 1–3 | PASS | |
| Speaking: Part 1, 2 or 3 alone, own questions and cue cards | PASS | Four criteria and feedback. No band is stored or shown for a part: the database refuses it, from a mentor and from the AI |
| Reading: full Academic and General Training | PASS | 60 minutes, 40 questions, marked in Postgres. General Training has its own band table |
| Reading: one passage | PASS | Ordinary homework with a score, no band |
| Listening: full 40 questions, one part | PASS | A whole test plays each part once and goes on where it would be after a reload. The teacher's own recording and questions: Batch 3 |
| Whole tests and parts straight from the Library, without a mock | PASS | The centre keeps its own copy. A test chosen for an unfinished mock is refused, because homework shows the answers |
| AI marking of writing and speaking | BLOCKED | The supervised beta: privacy, the paid check and Jamy's switch (`RELEASE-JANUARY-4.md`). The 80 answers and 50 recordings are now collected in the pilot. Until then mentors mark by the criteria |

Good to know:
- A whole 40-question test comes from the Library. A teacher's own material is one passage or one recording for each homework.
- General Training tests have to be written by Jamy: Platform → Tests, "Kind of test". The AI draft there writes Academic texts.
- ielts.org publishes General Training averages for 15, 23, 30 and 35 right answers; the steps between them are Jamy's estimate.
- Pictures (maps, diagrams) are not in Library tests yet.
- A timed test can be left on a phone: the clock and the recording go on. It is homework, so nothing is locked as in a mock.
- Since 0103 the mentor can also correct single criteria of an AI result; the AI's own marks stay stored beside them.

## Batch 5

| Requirement | Status | Note |
|---|---|---|
| Level (A1–C2), course and skill are three separate things | PASS | Any level with any course and any skill |
| General English, IELTS Academic, IELTS General Training | PASS | |
| Multiple choice, gaps, matching, reading and listening comprehension | PASS | Marked in Postgres |
| Word formation, verb forms, sentence correction and transformation, translation into English | PASS | A new question type, *Whole sentence*, marked against every sentence the teacher accepts. Ready-made exercises in "Add question" |
| Translation with many right answers, translation from English | PASS by hand | As an open answer; the teacher marks it |
| Paragraphs, emails, other writing; general speaking | PASS | The ready-made task asks for the length of the level |
| Mixed skills | PASS | A text to read and a recording with its own hidden script in one homework; counts as "Mixed" in progress |
| Marks and feedback by the level, by a mentor | PASS | Four criteria, 0 to 5; 3 is what the level asks for. No IELTS band is stored or shown |
| The whole path at each level, A1 to C2, without AI | PASS | `batch5.mjs`: written, approved, set, done on a phone, marked, result, progress |
| AI drafts follow the level: words, grammar, instructions, difficulty, answer length | PASS for the request | Each level sends its own rules (`level-guide.ts`). Tested with a stand-in: no paid call was made, so a teacher still has to judge real drafts at each level |
| AI marks by the level | BLOCKED | Built and tested with a stand-in. The level release of the supervised beta (0103), off, like the IELTS one. Spoken answers also wait for `speaking_ai_on` |

Good to know:
- In a *Whole sentence* question everything that is not on the list is wrong. Capitals, punctuation and short forms (don't / do not) do not matter; *'s* and *'d* are compared as written.
- The marks use Jamy's own wording for each level, not the text of the CEFR.
- With a spoken answer in it, a homework is not marked by the AI at all while speech is switched off: the mentor marks all of it.
- General English marked before 0102 keeps its percentages.

## Costs and results (all batches)

| Rule | Status |
|---|---|
| Questions with a key are marked in Postgres, no AI | PASS |
| One draft, set for many students | PASS |
| The same recording is not generated twice; the same answer is not assessed twice | PASS (0082, 0090) |
| Spending limits, a key per feature, limits per centre | PASS (0089–0092) |
| A mentor approves an AI result before the student sees it | PASS |
| A centre without AI has a full LMS | PASS: every homework type can be written, set, done and marked without it |

## Bringing it in

`scripts/staging-release.sh apply homework` runs 0098 after 0097, with its own go-ahead. The older app works with 0098, except that its Library page shows no answers and a mentor can't give a band to General English. The new app needs 0098. The way back is `supabase/rollback/0098_homework_correct.down.sql`: no row is lost, only the courses and who the Library was opened for. After 0098, open the Library for each centre that should see its answers; existing subscribers are opened by the migration.

`scripts/staging-release.sh apply workflow` runs 0099 after 0098, on its own go-ahead. The older app works with 0099; the new app needs it. The way back, `supabase/rollback/0099_homework_workflow.down.sql`, stops while homework for chosen students or withdrawn homework exists, because the older app would show it to the whole group; it deletes earlier attempts and drafts.

`scripts/staging-release.sh apply materials` runs 0100 after 0099, on its own go-ahead. The older app works with 0100; the new app needs it. The way back, `supabase/rollback/0100_homework_materials.down.sql`, stops while files, M4A or WAV recordings or the new figures are in use.

`scripts/staging-release.sh apply ielts` runs 0101 after 0100, on its own go-ahead. The older app works with 0101; the new app needs it. The way back, `supabase/rollback/0101_homework_ielts.down.sql`, stops while homework from a Library test, a single task or part, or a General Training test exists.

`scripts/staging-release.sh apply levels` runs 0102 after 0101, on its own go-ahead. The older app works with 0102; the new app needs it. The way back, `supabase/rollback/0102_homework_levels.down.sql`, stops while whole-sentence questions, mixed homework, marks for the level or jobs of the level release exist. Since 0103 the AI marks for the level come only from the supervised beta (`RELEASE-JANUARY-4.md`); don't switch `assess-2026-12.3` on.

`apply beta`, `apply bands` and `apply storage` run 0103, 0104 and 0105, each on its own go-ahead. The new app needs all three. The way back of 0103 stops while a beta release is in use or has marked anything, or while privacy records exist.

Local walk: `tests/e2e/local-stack.sh up`, the app and `fake-ai.mjs` (see `docs/ASSESSMENT-E2E.md`), `assessment-qa.mjs` once (it makes the centre and the people), then `node tests/e2e/homework/batch1.mjs`, `batch2.mjs`, `batch3.mjs`, `batch4.mjs` and `batch5.mjs`.

## Library: sets, files and answers (0106–0110, 29 December 2026)
Separate from the approved release: `docs/LIBRARY-RELEASE.md`. PASS means tested on this computer; staging is BLOCKED for every line until the approved release is through and each step has its go-ahead.

| Requirement | Status | How |
|---|---|---|
| Right answers not at once after handing in | PASS | 0108, all graded homework. The API sends no key either |
| Shown after the deadline or when all have handed in, by the mentor | PASS | "Show the right answers"; hidden again if the deadline is extended |
| Model answers staff only; shown only by the mentor after closing | PASS | A second button, `assignment_keys.staff_notes` |
| Never the whole answer bank | PASS | Nobody in a centre reads the keys; one set at a time where Jamy opened the Library, otherwise only of work that was set |
| Grammar and vocabulary A1–C2 | PASS | 0109 |
| Mixed skills | PASS | Text, recording and all question types in one homework |
| General English writing and speaking A1–C2 | PASS | Marks out of 5 for the level, never a band |
| Whole IELTS tests, single tasks and sections, Academic and General Training | PASS | Whole Reading and Listening as before; the rest as sets |
| Charts, tables, maps, diagrams, documents, recordings | PASS | 0110 and drawn charts |
| Maps or pictures inside a *whole* Reading or Listening test | FAIL | Not built; a single section with a map is a set |
| A set's recording made inside Jamy from its script | FAIL | Not built; it comes as a file |
| Everything assigned and marked without AI | PASS | Walked through in a centre with AI off: no request was made |
| Students' own practice, of anything | off | By decision. Closed in 0108 (it was open for articles and podcasts until then); later from a pool of its own |
| Pictures and sound on a real iPhone and a real Android phone | BLOCKED | Needs staging and two phones |
