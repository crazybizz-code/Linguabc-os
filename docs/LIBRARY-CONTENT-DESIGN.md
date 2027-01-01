# Library content: design for grammar, vocabulary, mixed, single parts, writing and speaking

_29 December 2026. **Built** on branch `claude/library-general-training`; not applied, deployed or merged._

> **This was the proposal. What was built differs in these points; `docs/LIBRARY-RELEASE.md` and `docs/LIBRARY-AUTHORS.md` are the current documents.**
> - The founder decided that right answers wait for the deadline or for everybody, and for the mentor, in **all** graded homework. That became a migration of its own, so the numbers moved: **0107** one check, **0108** answers, **0109** sets, **0110** files. Below, "0108" means today's 0109 and "0109" means today's 0110.
> - Model answers can be shown by the mentor after the homework closes, as a separate step.
> - A set never becomes free practice. Later practice gets its own pool.
> - 0108 does write to existing rows: homework that was closed already counts as shown.
> - `listening_section` has no `part` field: nothing would have used it.
> - Phases A to E are all built, files included.

## In short
- A Library set is **a homework assignment that Jamy wrote**. It is stored in the same shape, checked by the same database functions, marked by the same marking and set for a group in the same way. There is no second assessment system.
- One new content type, `library_sets`, holds all seven new materials. Articles, podcasts and whole tests stay where they are.
- **Tested today:** 17 made-up samples, at least one of each material, were turned into homework by today's `create_custom_assignment` in a throwaway database. All were accepted, and all 27 questions with a key were marked right by today's marking. No question type, rubric or level rule has to be added.
- What is really new: pictures, documents and own recordings in the Library, a place for model answers that students never receive, and the import, review and publishing of these sets.
- Three migrations (0107–0109), each with its own way back, after the approved release and after 0106.

## What is reused

| Need | Already there | New |
|---|---|---|
| Question types | `mc, multi, tfng, ynng, gap, sentence, matching, headings, open, speak`; `app.check_questions` | – |
| Marking with a key | `app.grade_one`, `app.mark_map` | – |
| IELTS criteria and bands | `app.check_course`, `app.has_band`, tasks in `src/lib/assessment/tasks.ts` | – |
| CEFR A1–C2 | `cefr_level`, `app.level_criteria` (four criteria, 0–5), `LEVEL_EXPECTS` | – |
| Timed tests, single parts, cue card, follow-ups | `app.check_exam`, 0083, 0092, 0101 | – |
| Charts, tables, processes, maps | `app.check_task_data`, `app.check_picture` (0100) | a Library bucket |
| Text and recording in one homework | `assignments.mixed` (0102) | – |
| Chosen students, deadline, return, attempts | `set_homework` (0099) | – |
| Draft, review, publish, audit | `library_imports`, `library_events`, fingerprint, `review_library_import` (0094) | a third kind of target |
| AI marking | the supervised beta (0103), mentors approve, no automatic release | – |

## The materials

| `material` | Course | Level | Contents | Result |
|---|---|---|---|---|
| `grammar_set` | General | A1–C2 | 5–40 questions with a key: choice, several choices, gap, whole sentence, matching | per cent, progress in Grammar |
| `vocabulary_set` | General | A1–C2 | the same types | per cent, progress in Vocabulary |
| `mixed_set` | any | A1–C2 | a text, a recording or both; any question type | per cent, progress in "mixed" |
| `reading_passage` | any | A1–C2 | one text, 3–14 questions | per cent, **no IELTS band** |
| `listening_section` | any | A1–C2 | one recording with its script, 3–10 questions, a map or plan if needed | per cent, **no IELTS band** |
| `writing_task` | IELTS | B1–C1 | `academic_1` (figures or picture required), `general_1` (letter), `task_2`, `full` | four IELTS criteria |
| `writing_task` | General | A1–C2 | `level`: email, story, report, … | four criteria, 0–5 for the level |
| `speaking_task` | IELTS | B1–C1 | `part_1`, `part_2` (cue card), `part_3`, `full`; follow-ups | IELTS criteria; an overall band only for `full` |
| `speaking_task` | General | A1–C2 | `level`: 1–10 questions, a picture if needed | four criteria, 0–5 for the level |

One passage has no band because a band needs 40 questions. That is today's rule for one part of a test, and it stays.

**Single parts of whole tests need nothing new.** Setting Passage 2 of a published Reading test or Section 3 of a Listening test as homework works since 0101. `reading_passage` and `listening_section` are for parts that don't belong to a test.

## Format
Same family, `jamy-library/1`, chosen by `material`. Every file has:

```json
{
  "format": "jamy-library/1", "material": "grammar_set",
  "external_id": "grammar-b1-001", "revision": 1,
  "title": "…", "level": "B1", "course": "general",
  "description": "…", "topics": ["present perfect"],
  "teacher_notes": "optional, never shown to students",
  "files": [{ "file": "handout.pdf", "name": "Handout" }]
}
```

Ids are `grammar|vocabulary|mixed|passage|section|writing|speaking`, the level, and **three** digits (999 a level; today's formats stop at 99). Old ids stay valid.

**Grammar, vocabulary**
```json
"groups": [{ "id": "g1", "instructions": "Match the words and the meanings.", "options": ["chef", "menu", "bill"] }],
"questions": [
  { "id": "q1", "type": "matching", "group": "g1", "prompt": "the person who cooks in a restaurant" },
  { "id": "q2", "type": "gap", "prompt": "She ___ (never / be) to London.", "max_words": 3 },
  { "id": "q3", "type": "sentence", "prompt": "Correct the sentence: He has went home." }],
"answers": {
  "q1": { "answer": 0, "explanation": null },
  "q2": { "accepted": ["has never been", "'s never been"], "explanation": "…" },
  "q3": { "accepted": ["He has gone home."], "explanation": null } }
```

**Mixed**: `passage`, `listening` or both, then `questions`, `answers` and, for written and spoken questions, `model_answers`.
```json
"passage": "…",
"listening": { "speakers": ["Ravshan", "Malika"], "script": "Malika: …\nRavshan: …", "recording": "old-bicycle.wav" }
```
`recording` is optional: without it Jamy makes the recording, which is a paid step of its own.

**Reading passage**: `passage`, `groups`, `questions`, `answers`. **Listening section**: `speakers`, `script`, `recording`, optional `part` 1–4, then the same.

**Writing**
```json
"material": "writing_task", "task": "academic_1", "course": "ielts_academic", "timed": true,
"prompt": "The chart below shows … Write at least 150 words.",
"data": { "chart": "bar", "title": "Travel to work", "unit": "% of workers",
          "columns": ["Way of travelling", "2005", "2025"], "rows": [["Car", "62", "45"], ["Bus", "21", "24"]] },
"model_answer": "optional, for mentors"
```
A map, a plan or a drawing is a picture instead: `"image": { "file": "paper-recycling.png", "alt": "Five steps with arrows: …" }`. `alt` is required. It serves students who can't see the picture and mentors, and the marker gets it too. If both exist, send the figures: they are exact and load faster.

**Speaking**
```json
"material": "speaking_task", "task": "part_2", "course": "ielts_academic", "timed": true,
"card": { "topic": "Describe a useful skill you learned outside school.",
          "points": ["what the skill is", "who taught you", "how long it took to learn"],
          "ending": "and explain why this skill is useful to you." },
"followup": "Would you like to teach this skill to someone else?"
```
Parts 1 and 3 have `questions` and `seconds`. `full` has `part_1`, `part_2` and `part_3`. General English has `questions` with `seconds` each.

The seven JSON Schemas and the 17 samples are sent with this document and are not in this public repository. The final samples for authors can stay outside it too. Four rules can't be said in JSON Schema, so the importer checks them:
1. Academic Task 1 has figures or a picture; a letter has neither.
2. Follow-ups need `timed: true` (they exist only in the test screen).
3. Mixed work has a text or a recording.
4. Everything `app.check_questions` checks: keys that fit, groups that exist, no option twice.

## Database

### 0107 – one check for homework, whoever wrote it (no change in behaviour)
`create_custom_assignment` checks and stores in one function. Its checks move to `app.check_homework(...)` and its building of `content` to `app.homework_content(...)`. The public functions keep their names, parameters and answers. This is what prevents a second system: 0108 calls the same two.

### 0108 – Library sets

```sql
create table public.library_sets (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('grammar_set','vocabulary_set','mixed_set','reading_passage','listening_section','writing_task','speaking_task')),
  title text not null, description text, topics text[] not null default '{}',
  skill public.skill not null, level public.cefr_level not null,
  course text not null check (course in ('general','ielts_academic','ielts_general')),
  mixed boolean not null default false,
  content jsonb not null,                 -- the shape of assignments.content, questions without answers
  status text not null default 'draft' check (status in ('draft','published','hidden')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table public.library_set_keys (
  set_id uuid primary key references public.library_sets (id) on delete cascade,
  answers jsonb not null default '{}', transcript text,
  staff_notes jsonb not null default '{}');   -- model answers and teacher notes

alter table public.assignments      add column library_set_id uuid references public.library_sets (id);
alter table public.assignment_keys  add column staff_notes jsonb;
alter table public.library_imports  add column set_id uuid unique references public.library_sets (id) on delete cascade;
```

These two tables have no `center_id`: like `library_items`, they belong to Jamy and not to a centre. The homework made from them has it.

- `library_imports`: exactly one of `item_id`, `test_id`, `set_id`; the new materials and id patterns.
- `import_library_batch`, `app.check_library_import`, `app.library_fingerprint`, `review_library_import`, `library_review_state`, `check_library_ready/publish` learn the third target.
- `set_library_set_status`, `delete_library_set` for Jamy's admins, by the rules articles have.
- `assign_library_set(center, set, group, due_at, instructions, students)`: the role check of `assign_library_test`, the centre's own copy of content and key, then `set_homework`. The same unchanged set is copied once per centre.
- The allowance (10 Library items without open access) counts sets too.
- `assign_library_item` starts to set `course` (`general`), which it leaves empty today.

### 0109 – files of the Library
- Private bucket `library-files`, `library/{uuid}.{png|jpg|webp|pdf|docx}`, 25 MB, written by Jamy's admins only. `library-audio` also takes M4A and WAV, as homework does since 0100.
- `library_files`: path, SHA-256, size, type, who uploaded it, and which set uses it.
- `app.check_picture`, `app.check_files` and the trigger that fills `assignment_files` accept a Library path **only** when the set the homework came from has that file. A centre cannot write a Library path into homework of its own.
- `app.file_in_use` and the storage cleanup know the bucket. A file that homework uses is never deleted.

**Homework refers to the Library's file; it does not copy it.** Postgres can't copy storage objects, so a copy could fail halfway. A published file never changes: a correction is a new file in a new set. Text, questions and key are copied, as today.

## Import with files
1. The admin chooses the JSON files **and** the pictures, documents and recordings together. The JSON names them by file name; no zip.
2. The browser runs today's checks (real type, size, whether every phone can play the recording) and redraws pictures, which removes the place a photo was taken.
3. The files go straight to storage. The JSON is checked with `dry_run`, then saved as drafts, all or none.
4. A missing file, a file nobody names, or a name used twice stops the import and says which.
5. Files of an import that never happened are offered to the cleanup.

## Review and publication
Draft → **reviewed** (a named admin, on the exact content, key and files) → published → hidden. Any change after the review needs a new review, as today. The review page shows the student's view, the key, model answers and notes, and one required checkbox per risk: the key is checked, the text and pictures are ours or licensed, the level fits, the course fits, the recording was heard to the end. Published sets are never edited: a correction gets a new id.

## Duplicates

| Found | Then |
|---|---|
| The same file again | unchanged, nothing happens |
| Same content under another id | refused (hash without title and notes) |
| Same title in the same material and level | refused |
| 15% or more of its five-word runs in another text | shown with the title and share; needs "I compared the texts". Covers all materials, so a passage taken from a whole test is found |
| The same question (words and options) in another set | shown with the set; three or more need the same confirmation |
| The same picture or recording (SHA-256) | shown |

Short sentences have few five-word runs, so grammar sets need the check on questions.

## Protecting keys

| | Student, parent | Mentor, academic manager | Owner, admin | Jamy admin |
|---|---|---|---|---|
| Set in the Library | no | published | published | all |
| Key, before it is set | no | only if Jamy opened the Library for the centre (0098) | same | yes |
| Key of set homework | after handing it in | own groups | yes | – |
| Script | after handing it in | with the key | with the key | yes |
| Model answers, teacher notes | **never** | with the key | with the key | yes |
| File | when the homework is theirs; a timed test only once it is opened | published | published | all |

**Why `staff_notes` is a column of its own:** `my_homework_result` gives a student the whole key, explanations included, as soon as they hand in. A model answer stored there would reach the first student who submits, and then the class.

The same is true of answers today: one student who finishes early sees the key while others still work. That is not new, but Library sets are reused, so it weighs more. See decision 2.

Model answers are not given to the AI marker either, so that students aren't marked by likeness to one text.

## Screens
- **Jamy admin**, `/platform/library`: the importer takes the new materials and files; a list with material, level, course, status; the review page.
- **Mentors**, Homework → Library: filters by skill, level and course; a preview; "Set for a group" with students, deadline and instructions, as for tests today.
- **Students**: no new screen. It is homework.
- All new words in English, Uzbek and Russian.

Not in this design: free practice by students from these sets, a paid catalogue per centre, editing a set in the browser, and mapping scores to a CEFR level. A set at B1 says "72% of a B1 set", never "you are B1".

## Without AI
Everything works without it: import, review, setting, marking with a key, and mentors marking written and spoken work by the same criteria. Three things may use AI, all existing: the recording from a script, marking by the supervised beta, and drafts. Each keeps its switch, key and spending limit. Importing never starts a paid call.

## Phases and estimate
The time is how long I expect to work on it: writing, plus two or three rounds of the full checks for each phase (SQL suite on both shapes, two rehearsals, browser walks). It leaves out approvals, the content itself and tests on real phones, which take people's time.

| Phase | Contents | My time |
|---|---|---|
| A | 0107: one check for homework, proof that nothing changes | about 1 hour |
| B | 0108: sets, import, review, publication, setting; all materials without files | 1.5–2 hours |
| C | Mentors' Library with filters and preview, three languages, browser walk | about 1 hour |
| D | 0109: files, own recordings, cleanup, the AI marker reads the Library's pictures | 1–1.5 hours |
| E | Packing script, authors' guide, matrix, a full rehearsal | about 1 hour |
| | **Together** | **5.5–6.5 hours** |

After B and C everything works except pictures, documents and own recordings; Academic Task 1 then works with figures. Every phase can be approved and stopped by itself.

## Bringing it in
1. The approved staging release goes first, unchanged.
2. **0106** (General Training, built) with its app: own backup, own go-ahead.
3. 0107, then 0108 and the app, then 0109 and the app: staging first, one step at a time, each with a backup and a go-ahead. Production only after the pilot is stable.
4. On staging: import made-up sets of each material, review, publish, set, hand in as a QA student, hide, and look at it again as the student.
5. Then the real content, 25 files at a time.

No existing row changes in any of them. The database goes before the app; the older app works with 0107 and 0108, and doesn't know sets.

## Way back

| | Rollback file | What stays |
|---|---|---|
| First of all | Hide the sets. Nothing new can be set; homework goes on | everything |
| 0109 | refused while homework uses a file of the Library | the files stay in storage |
| 0108 | removes sets, keys and their import history; `library_set_id` goes, **homework keeps its own copy, answers and marks**; refused while homework has `staff_notes`, unless they were exported first | all homework |
| 0107 | puts the old functions back, word for word | everything |

The order is 0109, 0108, 0107, and the older app before each. Once homework with Library pictures has been set, going back further than 0109 needs those files copied to the centre first. That is why 0109 is last and apart.

## Tests that decide whether it is done
- Every sample of every material: import, review, publish, set, hand in, mark, for A1 to C2.
- 0107: the results of the old and the new functions are the same for every homework of the test suite.
- As student, parent, mentor of another group, another centre, and without signing in: no key, script, model answer, note or file that isn't theirs, through the API as well.
- A set changed after the review can't be published. Two imports at once make one set.
- Hidden or corrected sets change nothing for homework already set.
- No band on a single passage, a single section, General English or one part of Speaking.
- Each way back restores the schema exactly, on staging's and production's shape.

## Risks
| Risk | What we do |
|---|---|
| 0107 touches the path all homework uses | on its own, no new feature in it, compared with the old results |
| Wrong keys in bought or written content | a named reviewer, and hiding takes one click; marks already given stay |
| Licences of pictures and texts | a required checkbox, stored with the reviewer's name |
| Accepted answers too narrow (gap, sentence) | the review page lists them; a mentor can correct a mark by hand |
| V1 is due on 15 January | A–C don't depend on D and E |

## Decisions for the founder
1. **Start with A–C, and D–E after the pilot?** Recommended: yes.
2. **When do students see the key of Library homework?** Recommended: after the deadline or when everyone has handed in, instead of at once. It needs a small change to results for Library homework only.
3. **May students ever see a model answer?** Recommended: no at first; later, if the mentor chooses it after marking.
4. **Can free practice use these sets?** Recommended: not now, because it gives the answers away.
