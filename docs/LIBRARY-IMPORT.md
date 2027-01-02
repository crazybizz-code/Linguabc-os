# Importing the Jamy library

_27 December 2026. Branch `claude/library-importer`, from `4b0feec`. Migration **0094**. Nothing is applied, deployed or merged._

**This repository is public. Library files, answer keys and scripts never go into it.** `.gitignore` names the usual files and a unit test fails when a tracked JSON file is a library file. Tests use made-up texts (`tests/ts/fixtures/library.mjs`).

## Before importing: check and pack the files
Free, offline, on the computer that has the files (Node 22, this repository). Put them into `library-content/`, which git ignores, or a folder outside the repository.

```bash
node --no-warnings scripts/library-batches.mjs library-content --expect plan.txt
```

It runs the importer's own checks on every file, then finds the same id, content or title twice and texts that share 15% of their five-word runs, counted as the database counts them. It writes into `library-content/batches`:
- `batch-01-article.json` and so on: 25 articles or podcasts, or 5 tests, at most 4 MB. **Choose one in the importer, review and publish it, then take the next.**
- `review.csv`: a row for each item, for the readers to sign: every key checked, text our own, recording heard.
- `problems.txt`: what goes back to the authors. Neither has a question, an answer or a text in it.

`plan.txt` is optional: the ids that were ordered, to see what is missing.

## Using it
`/platform/library`, for Jamy platform admins only (anyone else gets a 404, and the database refuses them too).

1. **Choose files**: JSON in the format `jamy-library/1`, up to 25 files and 4 MB at once. A file is one item or a list of items.
2. **Check the files.** Nothing is saved except the result of the check.
3. **Import as drafts.** All files or none.
4. Open each item, read it with its key, **mark it as reviewed**, then **publish**. Podcasts and listening tests are recorded first, on their own pages.

| Rule | What happens |
|---|---|
| The same file again | Unchanged. Sending one batch twice (a lost connection) does nothing twice |
| Changed file, same `external_id` | Needs a higher `revision`, and the item must still be an unedited draft |
| Item published or hidden | Refused: a correction gets a new `external_id` |
| Same content or same title as another item | Refused |
| 15% or more of its five-word runs are in another text | Shown with the title and share; imported only after "I compared the texts" |
| Script changed | Its recording is dropped; other parts keep theirs |
| Anything changed after the review, a recording included | Publishing is refused until it is reviewed again |

Error messages name places (`q7`, `s2`), never a question or an answer, because they are kept.

## Whole packages with their recordings: `scripts/library-import.mjs`
_2 January 2027. No migration and no change of the app. Tested on the local stack; not run on staging or production._

Jamy's pages can record a podcast or a listening section, but can't take an MP3 that already exists. This tool imports packages of files and attaches their recordings, as the signed-in platform admin and through the same database functions as the pages. Sets with their recordings, pictures and documents too. It cannot review or publish and makes no paid call. Production needs its own approval: `LIBRARY-PUBLICATION.md`, "Production".

A package is a folder with a `manifest.json` (for each item: `external_id`, `title`, `material`, `json_file`, `json_sha256`, `audio` with `name`, `sha256`, `bytes`, `duration_seconds`, `section_id`, `script_sha256`, and `missing_audio`), the JSON files, and the MP3s. The files of a set are named in `files` or `audio` with `name`, `sha256`, `bytes`.

**Or any folder as the importer page takes it:** `.json` files (one item or a list) with their recordings, pictures and documents beside them. Recordings of podcasts and tests are found by name (`podcast-a1-01.mp3`, `listening-mock-01-s2.mp3`). Such a folder is closed where it was made with `seal`, which writes `SHA256SUMS`; a file that was changed, added or lost afterwards is refused. Here nothing says which script a recording was made from, so a person compares them.

Keep packages outside the repository: a folder in it that git does not ignore is refused.

```bash
export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=…   # the publishable key; the secret key is refused
node --no-warnings scripts/library-import.mjs seal   <folder>               # offline, once, where the files were made: SHA256SUMS
node --no-warnings scripts/library-import.mjs check  <packages…>            # offline: files, checksums, scripts, sections, lengths, duplicates
node --no-warnings scripts/library-import.mjs plan   <packages…>            # signs in and asks the database; stores nothing but the result of the check
node --no-warnings scripts/library-import.mjs import <packages…>            # drafts, then recordings
node --no-warnings scripts/library-import.mjs verify <packages…>            # reads everything back; files byte for byte
node --no-warnings scripts/library-import.mjs undo   <log file>             # removes what that import made and nobody has touched
```

It asks for the email, the password and the authenticator code. For staging add `--staging`; `import` and `undo` then also ask for the word STAGING.

| Option | |
|---|---|
| `--hold list.txt` | Recordings that must not be attached yet, one name a line (`listening-mock-01-s2  # why`). The item stays a draft that can't be published |
| `--update` | On production only: also corrects drafts that are there already. An undo does not bring the old text back |
| `--replace` | A new take of a recording that is already attached. Without it, refused |
| `--similar list.csv` | Texts that repeat another one, see below |
| `--report file.json` | The result for each item. No question or answer in it |

- **Again, or after a lost connection:** run the same command. What is there is recognised by its content; only what is missing is added.
- **Refused:** a recording made from another version of the script, a file that isn't the one in the manifest, the same recording twice, a draft edited in Jamy, anything already published.
- The bucket for podcasts is public (as for podcasts recorded in Jamy): whoever has the unguessable link of a draft can hear it. Recordings of tests are private.
- `check` proves that a file is the one the manifest names. **It can't hear what is said in it.** Listen to each recording before publishing.
- **A listening section is recorded from its stored script, never from the plain one in the file.** The import adds the exam's announcements and pauses (`src/lib/ai/listening-frame.ts`): the opening, 30 seconds to read before each five questions (45 before part 4), half a minute to check after parts 1–3. So the file must stay plain (written in it, they would be heard twice), and `script_sha256` of a section is that of the script with them. A recording made from the plain script is refused. The two minutes at the end are announced but not in the recording: the mock starts its own two-minute clock when the last recording ends, and homework runs on the rest of the 40 minutes.

**On staging, after the approved release, 0106–0110 and the Library app, with its own go-ahead:** `check`, `plan --staging`, `import --staging --hold list.txt`, `verify --staging`. Then a person hears, reviews and publishes each item. Way back: a draft is deleted on its page.

### Similar texts
`check` compares every item of the package with every other, and `plan` and `import` also with the whole Library, by the database's own rules: 15% of the five-word runs, or three same questions. Nothing is stored while a pair is open. **There is no way to accept them all at once.**

`--similar list.csv` writes the pairs into a file outside the repository, with the text they share and how much is left without the usual exam instructions. A person reads both items and fills in, for each pair: `different` or `repeat`, who and when (`name, 2 January`), and why. Then the same command with the same file. An answer holds for exactly these two texts; a changed one is asked about again. `repeat` stops the import until one of the two is taken out. It compares words: the same idea in other words is for the reviewer to notice.

### The log and the way back
Every import writes a log: `~/.jamy-library-runs/<project>-<package number>.jsonl`, or in the folder `LIBRARY_RUNS`. It names ids, paths and checksums, no text and no key; each line is written before the thing is done. **Keep it: the undo needs it.** The same package again goes on in the same log.

`undo` shows what it would remove, then asks. It removes a draft only if this import made it and nobody has reviewed, published, edited or recorded it since; after that the files this import stored and nothing uses any more. Everything else stays and is named. Import and undo compare the rest of the Library before and after, and say so if anything changed. The history of checks and events stays.

Tests: `tests/ts/library-packages.test.mjs`; `tests/e2e/library-import-qa.mjs` on the local stack (the tool as on production, with cut connections and killed runs).

## For reviewers: do not record again
The imported recordings are finished. Until Jamy keeps earlier versions (`docs/RECORDER-PLAN.md`):

- **Never press "Record again", "Generate audio" or "Write with AI"** on an imported podcast or listening test. A recording is paid for, and after **Save** the finished one is lost. Don't change the script either.
- **Pressed by mistake? Do not press Save.** Leave or reload the page: the finished recording is still there. Then tell the founder.
- **Already saved?** Don't publish and don't record again. While the item is a draft, the finished file can be put back from the private package.
- **Something sounds wrong?** Write down the item, the part, the time and what you heard. Don't repair it yourself.

## Reading tests: Academic or General Training (0106)
_Branch `claude/library-general-training`. Built and tested locally; not applied or deployed._

Every `reading_test` says which IELTS it is. Without `course` the file is refused, because the band depends on it: 30 right answers of 40 are band 7.0 in Academic and 6.0 in General Training. A listening test has no `course`: it is the same for both.

- **Academic:** `"course": "ielts_academic"`. Three sections with a `passage` each, as before.
- **General Training:** `"course": "ielts_general"`. Section 1 has two to eight short texts, Section 2 two, Section 3 one long text. They become one passage, in order, with their titles. A total outside 2,150–2,375 words is a warning.

```json
{ "format": "jamy-library/1", "material": "reading_test", "external_id": "reading-mock-07", "course": "ielts_general", "…": "…",
  "sections": [
    { "id": "s1", "title": "Section 1", "texts": [{ "title": "Swimming pool: opening hours", "text": "…" }, { "title": "Lost property", "text": "…" }], "questions": ["…"] },
    { "id": "s2", "title": "Section 2", "texts": [{ "title": "Your first week at work", "text": "…" }, { "title": "Holidays and sick days", "text": "…" }], "questions": ["…"] },
    { "id": "s3", "title": "Section 3", "texts": [{ "title": "How bridges are built", "text": "…" }], "questions": ["…"] }] }
```

The review page shows the kind and the band 30 right answers give, and asks the reviewer to confirm it. Changing the kind asks for a new review. The same test imported as the other kind is refused as a duplicate.

**Limits.** Homework and mocks set from a test before its kind was corrected keep their own copy and band. Reading tests imported before 0106 count as Academic: check them before publishing.

**Bringing it in: after the approved release (0083–0105), as a step of its own** with a backup and a go-ahead. `scripts/staging-release.sh` doesn't have this step on purpose; add it then. Apply 0106, then deploy the app right after it: until both are there, importing a Reading test is refused; everything else works. Way back: the older app, then `supabase/rollback/0106_library_general_training.down.sql`.

## Sets: grammar, vocabulary, mixed, reading, listening, writing, speaking (0109, 0110)
_Branch `claude/library-general-training`. Built and tested locally; not applied or deployed._

The same page imports them, with the same steps and rules as above, and with their pictures, documents and recordings chosen together with the `.json`. For authors: `docs/LIBRARY-AUTHORS.md`. How it is brought in, and which existing files need a change: `docs/LIBRARY-RELEASE.md`.

- The files go straight from the browser to private storage when **Import** is pressed; a check stores nothing. Their names there come from their content, so nothing is ever overwritten.
- Also a possible copy: three or more questions with the same words and options as in another set. The sentences every IELTS task has are not counted. The same title is refused only within one kind and level.
- A published set is corrected by putting it back to draft and importing a higher `revision`. Homework already set keeps its version, its files too.
- Code: `src/lib/library/sets.ts` (format), `files.ts` (files), `app.check_library_set` and `app.check_library_files` (the database checks again). Tests: `49r_library_sets.sh`, `49s_library_files.sh`, `tests/ts/library-sets.test.mjs`, `library-files.test.mjs`, `tests/e2e/library-sets-qa.mjs`.

## How it is built
- `src/lib/library/import.ts`: the format and its rules (zod plus checks), and the conversion to what is stored. The database checks everything again (`app.check_library_import`), so a mistake or a forged request cannot get past the app.
- `import_library_batch(batch, items, dry_run, errors, accept_similar)`: one transaction and one import at a time. It always stores `draft`. The app calls it as the signed-in admin, never with the secret key.
- `library_review_state`, `review_library_import`, `set_library_article_status`, `delete_library_article`. Publishing a podcast or a test from its own page follows the same rules.
- **Keys** are checked at saving and at publishing, for podcasts written in Jamy too (they were not before). They are in `library_answer_keys` and `library_test_keys`, scripts of tests in the latter.
- **Homework keeps its own copy** (`assignment_materials`): text, recording link, transcript and words, taken when the item is first set in a centre. Hiding, unpublishing or correcting the item changes nothing for students who have it. Homework set before 0094 gets its copy when 0094 is applied. To withdraw a text everywhere (a licence, for example), its rows here have to be removed as well.
- **Audit:** `library_import_batches` (every check and import with its result), `library_imports` (file, revision, hash, who imported, who reviewed), `library_events` (every import, review and change of status, by triggers, so also from other pages). Only platform admins read them; nobody writes them directly.
- **Options:** `optionTexts` cuts "A.", "ii)" or "1." only when the whole list counts up. "15 minutes" and "A new library" stay whole. Stored content is not changed.

Not covered: a library item placed in a group's *course materials* still says "no longer available" when it is hidden. The `discussion` questions are stored and shown to the reviewer, not yet to students.

## Tests
```bash
npm run test:ts
su postgres -c "bash supabase/tests/run.sh"          # section 94: 49c_library_import.sh
su postgres -c "bash supabase/tests/rehearse_staging.sh"
node --no-warnings tests/e2e/library-qa.mjs          # local stack only, see the file
```

## Migration
**0094 only.** It needs 0092. It does not need **0093, which stays reserved for switching on calibrated assessment**; they can be applied in either order. It adds four tables and changes three existing functions and `app.podcast_audio_used`. No existing row is changed. `supabase/rollback/0094_library_import.down.sql` restores the schema exactly; it refuses while homework uses a hidden item, and it loses the import history.

When 0094 is applied before 0093, give 0093 its own step in `scripts/staging-release.sh` at that time: the script goes by the highest number.

## Bringing it in
The approved staging release (0083–0092, app `4b0feec`) goes first and does not change.

1. The release passes its last checkpoint on staging.
2. If the release branch moved on, merge it into `claude/library-importer` and run the tests above again.
3. **Staging, with its own go-ahead and a fresh backup:** `scripts/staging-release.sh apply library`, then deploy the app of this branch. The older app works with 0094, and the new one works before it (without the import).
4. On staging: import two made-up files, review, publish, set one as homework, hide it, open the homework as the student. Check that an owner gets a 404 on `/platform/library`.
5. **Before production**, read only: `supabase/queries/option-markers.sql` lists the options that will look different. Anything under `look_at_it` is read by a person first.
6. Production after the pilot's release is stable, with its own go-ahead: backup, 0094, app. Then the real content, in small batches.

Way back: the older app first, then `scripts/staging-release.sh undo 0094`.
