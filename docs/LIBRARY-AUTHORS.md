# Jamy Library: guide for authors

Format `jamy-library/1`. This guide is for **sets**: grammar, vocabulary, mixed, reading, listening, writing and speaking work, A1 to C2, General English and IELTS. Articles, podcasts and whole Reading and Listening tests are in `docs/LIBRARY-IMPORT.md`.

**One file is one set, and one set is one homework.** Library files, keys and recordings never go into the repository: it is public.

## Start
On a computer with Node 22 and this repository:

```bash
npm ci
```

```bash
node --no-warnings scripts/library-kit.mjs write
```

This makes `jamy-library-kit/`: a JSON Schema for every kind, 17 correct examples with their pictures, and this guide. The two example recordings are half a second of silence: they only show where a recording goes.

## Check your work
One file, or a folder with files, pictures and recordings together. Nothing is sent or saved.

```bash
node --no-warnings scripts/library-kit.mjs check library-content
```

Then find copies between files and pack everything for the importer:

```bash
node --no-warnings scripts/library-batches.mjs library-content --expect plan.txt
```

`WRONG` must be corrected. `look` is a question for you: the file can be imported. A schema alone is not enough: it cannot see that an answer is missing or that a gap's words are not in the text. Always run the check.

## What every set has
| Field | Rule |
|---|---|
| `format` | `"jamy-library/1"` |
| `material` | the kind, from the table below |
| `external_id` | the kind's word, the level, three digits: `grammar-b1-001`. Never used twice |
| `revision` | `1`; one higher for every correction |
| `title` | 3 to 200 characters. Not twice for one kind and level |
| `level` | `A1` to `C2`, the same as in the id |
| `course` | `general`, `ielts_academic` or `ielts_general` (General Training) |
| `description` | one sentence for teachers, 10 to 300 characters |
| `topics` | 1 to 5, small letters: `["travel", "past simple"]`. Teachers search by them |
| `teacher_notes` | may be left out. Only teachers see it |
| `files` | may be left out. Up to 10 documents or pictures for the whole set |

An unknown field is an error, so a spelling mistake never disappears.

| `material` | Id | Levels | Course | Contents |
|---|---|---|---|---|
| `grammar_set` | `grammar-` | A1–C2 | general | 5–40 questions |
| `vocabulary_set` | `vocabulary-` | A1–C2 | general | 5–40 questions |
| `mixed_set` | `mixed-` | A1–C2 | any | a `passage`, a `listening` part or both; 5–60 questions of every type |
| `reading_passage` | `passage-` | A1–C2 | any | `passage`, 3–20 questions |
| `listening_section` | `section-` | A1–C2 | any | `speakers`, `script`, `recording`, 3–20 questions |
| `writing_task` | `writing-` | A1–C2; IELTS B1–C1 | any | see Writing |
| `speaking_task` | `speaking-` | A1–C2; IELTS B1–C1 | any | see Speaking |

**Whole IELTS tests:** Reading and Listening as `reading_test` and `listening_test`; Writing and Speaking as `"task": "full"`. **One task or section** is a set. A Reading section of General Training is a `reading_passage` with `"course": "ielts_general"`.

Expected length of a text or script in words: A1 40–220, A2 60–350, B1 100–600, B2 150–900, C1 200–1,100, C2 250–1,300. Outside it you get a `look`.

## Questions
Numbered `q1`, `q2`, `q3` through the whole file. `prompt` is the question. The right answer is never in the question: it goes to `answers`, under the question's id.

| `type` | What | In the question | In `answers` |
|---|---|---|---|
| `mc` | one right answer | `options`, 2–8 | `"answer": 1` (position, the first is 0) |
| `multi` | choose two | `options`, 4–8 | `"answer": [0, 3]` |
| `tfng` | True / False / Not given | | `"answer": "true"`, `"false"` or `"not_given"` |
| `ynng` | Yes / No / Not given | | `"answer": "yes"`, `"no"` or `"not_given"` |
| `gap` | a missing word | `___` in the prompt, `max_words` 1–5 | `"accepted": ["bill", "the bill"]` |
| `sentence` | a whole sentence: correct it, change it, put it in order | | `"accepted": ["He didn't go."]` |
| `matching` | one of a shared list | `group` | `"answer": 2` |
| `headings` | a heading for a paragraph | `group` | `"answer": 2` |
| `open` | a written answer | `marks` 1–100 | none: a teacher marks it |
| `speak` | a spoken answer | `max_seconds` 15–300, `marks` | none: a teacher marks it |

Which types go where: grammar and vocabulary `mc multi gap sentence matching`; reading `mc multi tfng ynng gap matching headings`; listening `mc multi tfng gap matching`; mixed all of them.

- Every answer also has `"explanation"`: up to 500 characters on why, or `null`.
- Give **every** correct form in `accepted`: with and without the article, both spellings, `didn't` and `did not`. Capital letters and full stops do not matter.
- In reading and listening, an accepted gap answer must be in the text or script. In a mixed set this is not checked, because the question may be grammar.
- Leave out `A.`, `B)` or `ii` in front of options: Jamy adds them.
- Do not make most of the multiple choice answers the same letter.

A **group** is a shared list or instruction for questions that stand one after the other:

```json
"groups": [{ "id": "g1", "instructions": "Match the words and the meanings. There is one extra word.", "options": ["a chef", "a menu", "a bill"] }]
```

`model_answers` (mixed sets) and `model_answer` (writing, speaking): a good answer to an `open` or `speak` question. Only teachers see it. A teacher can show it to students after the homework has closed.

## Pictures, charts, documents, recordings
**A chart or table: write the numbers, Jamy draws it.** It stays sharp on a phone and needs no picture. `chart` is `table`, `bar`, `line`, `pie` or `process`. Up to 3 columns of numbers, 6 slices in a pie. A `process` has two columns: the step and what happens.

```json
"data": { "chart": "bar", "title": "How people travel to work", "unit": "%", "columns": ["Town", "Car", "Bus"], "rows": [["Belmore", "55", "30"], ["Aston", "40", "42"]] }
```

**A map, plan, diagram or photo: a file beside the `.json`.**

```json
"image": { "file": "sports-centre-plan.png", "alt": "Plan of a sports centre. Main door at the bottom. Room A on the left of the door, room B on the right." }
```

- `image` and `data` go on a question, on a group, or on a writing task.
- `alt` is required for them: 20 to 1,500 characters that say what is to be seen, but not the answer. Students who cannot see the picture get it.
- Documents and pictures for the whole set: `"files": [{ "file": "timetable.pdf", "name": "Bus timetable" }]`.
- A recording: `"recording": "running-club.mp3"`. In a mixed set it stands inside `listening`.

| File | Limit |
|---|---|
| PNG, JPG, WEBP | 3 MB, 200 to 4,000 pixels on each side |
| PDF, DOCX | 25 MB |
| MP3, M4A, WAV | 50 MB |

File names: small letters, digits and dashes, each name once: `town-map-2.png`. A photo that says where it was taken is refused: save it again without that information. **Only use pictures, texts and recordings that are ours.**

A **script** has the name of the speaker on each line, the same names as in `speakers`: `Olga: Hello, is this the running club?` Students get the script only together with the right answers. A listening set without a recording can be imported, but not published.

## Writing
| `task` | `course` | Has |
|---|---|---|
| `level` | `general` | `prompt`, `marks`; may have `image` or `data` |
| `academic_1` | `ielts_academic` | `prompt` and `image` or `data` |
| `general_1` | `ielts_general` | `prompt`: the letter, with its three points |
| `task_2` | either IELTS | `prompt` |
| `full` | either IELTS | `task_1` and `task_2`, always timed |

`"timed": true` opens the exam screen with its clock; `false` is ordinary homework. Say how many words: "Write at least 250 words."

## Speaking
| `task` | Has |
|---|---|
| `level` (`general`) | `questions`: 1–10, each with `prompt` and `seconds` |
| `part_1` | `questions`: 3–8 texts, `seconds` 15–60 |
| `part_2` | `card`: `topic`, 3–4 `points`, `ending`; may have `followup` |
| `part_3` | `questions`: 2–6 with `prompt`, may have `followup`; `seconds` 30–120 |
| `full` | `part_1`, `part_2`, `part_3`, always timed. At most 14 questions together, 4 of them follow-ups |

## Marking
Everything here works **without AI**. Choices, gaps and sentences are marked at once by the key. Writing and speaking are marked by the teacher. Where a centre has AI marking, a teacher still approves every result.

## Corrections
- Still a draft: raise `revision` by one and import again. Choose its pictures and recording again too.
- Published: Jamy puts it back to draft first, then the same. It is reviewed again.
- Homework that was already set keeps the version it was set with.

## Before you send
1. The check says `0 to correct`, and you have read every `look`.
2. Somebody else did the set without the key and got full marks.
3. The level is right for the words and grammar **in the questions** too, not only in the text.
4. Names, places and facts are made up or checked. No real students. Nothing copied from a book, a website or a past exam.
