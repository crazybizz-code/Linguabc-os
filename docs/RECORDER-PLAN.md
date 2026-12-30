# Jamy's own recorder: natural speech, single lines, revisions

_30 December 2026. **Plan only; nothing is built.** Approved by the founder with one condition: it starts after the staging release has passed C0–C9 (`docs/RELEASE-JANUARY-4.md`)._

**Start:** C9 is signed. New branch `claude/native-recorder` from the commit that is then on staging. It is not part of the approved release or of the Library release (0106–0110).

**Not allowed without a new approval:** a paid voice call, applying a migration, a deployment. Tests use a fake voice service on the local computer.

## Read this first
- **Today a finished recording is lost when its replacement is saved.** The storage rules refuse to delete a file that an item still uses, so pressing Record alone costs money but loses nothing. After **Save**:
  - podcast: `savePodcast` deletes the old file;
  - listening section: the old file stays in storage, but nothing points to it and no page can bring it back.
  - "Write with AI" also takes the recording off the item, and a script that no longer matches asks for a new recording. A new revision imported with a changed script drops it as well.
- Until the rules below are live, nobody uses Record or "Write with AI" on an imported item (`docs/LIBRARY-IMPORT.md`, "For reviewers").
- **A changed pronunciation or speed changes the segment hash.** Every line it touches is paid for again when that script is recorded again. Only new recordings should use the new settings.
- **The speaking examiner uses the same `speak()`.** Its voice must stay as it is unless it is changed on purpose.
- `workers/tts` builds the same hash in Python. The shared test vector must pass on both sides.

## Keeping versions: mandatory (founder, 30 December)
These are conditions for release, not options. The database enforces them, not only the page.

1. **Making a new take never deletes or detaches an approved recording**, whether the take succeeds, fails, is stopped halfway or is never saved.
2. **A new take starts as "waiting for review".** The approved recording stays in use until a reviewer has listened and switched on purpose. The switch stores who and when.
3. **The previous version can be restored** at any time, free, without a voice call. Restoring is a reviewed switch too.
4. **No automatic path deletes a version:** not saving, not "Write with AI", not a new import, not the clean-up of `0105`. Removing one is a separate act by a platform admin, refused for a recording that is approved or in use.
5. A published item, and homework already set, keep the version they have.

**Tests that must pass before release:** a voice error before the first line and in the middle; an upload that fails; the budget reached; two people recording at once; a page closed halfway; a save without review (refused); switch and restore, compared byte for byte; a delete sent straight to storage by an admin (refused); import of a changed script; the clean-up run. After each, the approved file is there and still in use.

## What to build

| # | Requirement | How | Done when |
|---|---|---|---|
| 1 | Speed, slower introductions, natural pauses | A speed for each role and voice, sent as `prosody.speed` and part of the hash. Announcements are spoken a sentence at a time with a set silence between them | Announcements 135–145 words a minute, 0.6–1 s between sentences; a dialogue near 155 |
| 2 | IELTS, names, dates, numbers, spelled surnames | `SAY` sends `<\|phoneme_start\|>AY1 EH0 L T S<\|phoneme_end\|>` for IELTS (Fish S2 only; other engines keep the respelling). A list of pronunciations for each script, for names. Tests for dates, times, prices, phone numbers, "double L" | The transcript keeps the real spelling; the text sent is shown before recording |
| 3 | A voice for each speaker | `defaultCast` gives two speakers the same voice when voices run out: refuse instead. The approved four become the default for the library | Two speakers in one script can't share a voice |
| 4 | Preview, one line again, revisions | A list of lines with play and "Record again". Each take is a row (script hash, settings, voices, bytes, who, when, review) | Every rule and test in "Keeping versions" |
| 5 | No overlap, extra speech, doubled announcements | Turns are already spoken one by one. New: refuse a script with an announcement twice; compare length with the number of words, line by line, and flag a line that is far off | A doubled frame and a line with extra speech are both caught in tests |
| 6 | Pauses to read and check | `READ`, `READ_LONG` and `CHECK` in `listening-frame.ts` become settings of the test, with today's 30/45/30 as default | See "Pauses" |
| 7 | Podcast speed by level | A target for each level: A1 about 115–120 words a minute, A2 135–140, B1 and B2 155, C1 up to 165 | The page shows the measured pace and warns outside the range |
| 8 | Budgets | Every take, a single line too, goes through `withAdminAi` or the centre's own path and reserves `speechLimit` first. The bytes counted are the bytes sent, phonetic text included | With the limit reached, "Record again" is refused before any call |

## Pauses
The recording holds the time to read and the 30 seconds after parts 1–3. The two minutes at the end of the test are **not** in it: the mock starts its own clock then. The page shows both together, and the recorder refuses a final check pause in part 4.

## Database
Requirements 1–3 and 5–8 may need only the settings of a recording. Requirement 4 needs a table for takes, with `center_id`, RLS and a section in the SQL suite. The clean-up of unused files (`0105`) must count a kept take as used. The number of the migration is chosen when the work starts.

## Known from the 28 recordings
- Voices: narrator 0.84, 0.88 and 0.82 for the two main speakers, 0.86 for the fourth. Long turns still came out 5–15% slow, so the speed needs to be set after listening to a line, not once for all.
- Changing speed changes loudness by up to 4 dB. The server has no audio tools: look first at what Fish offers for loudness.
- Two recognisers found 2 lines of 533 that needed a second take. A person still has to listen.

## Order
**4 first**, so nothing can be lost while the rest is tried out; then 1, 2, 3 and 8 together; then 5 and 6; then 7. Each with tests before the next. A paid test is one short section, with its own approval.
