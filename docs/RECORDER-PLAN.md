# Jamy's own recorder: natural speech, single lines, revisions

_30 December 2026. **Plan only; nothing is built.** Approved by the founder with one condition: it starts after the staging release has passed C0–C9 (`docs/RELEASE-JANUARY-4.md`)._

**Start:** C9 is signed. New branch `claude/native-recorder` from the commit that is then on staging. It is not part of the approved release or of the Library release (0106–0110).

**Not allowed without a new approval:** a paid voice call, applying a migration, a deployment. Tests use a fake voice service on the local computer.

## Read this first
- **Record deletes the old recording at once** (`recordSection` in `platform/tests/actions.ts`; `platform/podcasts/actions.ts` and `homework/new/actions.ts` need the same look). Until step 4 is live, nobody presses Record on one of the 76 finished recordings.
- **A changed pronunciation or speed changes the segment hash.** Every line it touches is paid for again when that script is recorded again. Only new recordings should use the new settings.
- **The speaking examiner uses the same `speak()`.** Its voice must stay as it is unless it is changed on purpose.
- `workers/tts` builds the same hash in Python. The shared test vector must pass on both sides.

## What to build

| # | Requirement | How | Done when |
|---|---|---|---|
| 1 | Speed, slower introductions, natural pauses | A speed for each role and voice, sent as `prosody.speed` and part of the hash. Announcements are spoken a sentence at a time with a set silence between them | Announcements 135–145 words a minute, 0.6–1 s between sentences; a dialogue near 155 |
| 2 | IELTS, names, dates, numbers, spelled surnames | `SAY` sends `<\|phoneme_start\|>AY1 EH0 L T S<\|phoneme_end\|>` for IELTS (Fish S2 only; other engines keep the respelling). A list of pronunciations for each script, for names. Tests for dates, times, prices, phone numbers, "double L" | The transcript keeps the real spelling; the text sent is shown before recording |
| 3 | A voice for each speaker | `defaultCast` gives two speakers the same voice when voices run out: refuse instead. The approved four become the default for the library | Two speakers in one script can't share a voice |
| 4 | Preview, one line again, revisions | A list of lines with play and "Record again". Each take is a row (script hash, settings, voices, bytes, who, when); the recording in use is chosen, and older ones stay until they are removed on purpose | Going back to an earlier take works and costs nothing |
| 5 | No overlap, extra speech, doubled announcements | Turns are already spoken one by one. New: refuse a script with an announcement twice; compare length with the number of words, line by line, and flag a line that is far off | A doubled frame and a line with extra speech are both caught in tests |
| 6 | Pauses to read and check | `READ`, `READ_LONG` and `CHECK` in `listening-frame.ts` become settings of the test, with today's 30/45/30 as default | See "Pauses" |
| 7 | Podcast speed by level | A target for each level: A1 about 115–120 words a minute, A2 135–140, B1 and B2 155, C1 up to 165 | The page shows the measured pace and warns outside the range |
| 8 | Budgets | Every take, a single line too, goes through `withAdminAi` or the centre's own path and reserves `speechLimit` first. The bytes counted are the bytes sent, phonetic text included | With the limit reached, "Record again" is refused before any call |

## Pauses
The recording holds the time to read and the 30 seconds after parts 1–3. The two minutes at the end of the test are **not** in it: the mock starts its own clock then. The page shows both together, and the recorder refuses a final check pause in part 4.

## Database
Steps 1–3 and 5–8 may need only the settings of a recording. Step 4 needs a table for takes, with `center_id`, RLS and a section in the SQL suite. The clean-up of unused files (`0105`) must count a kept take as used. The number of the migration is chosen when the work starts.

## Known from the 28 recordings
- Voices: narrator 0.84, 0.88 and 0.82 for the two main speakers, 0.86 for the fourth. Long turns still came out 5–15% slow, so the speed needs to be set after listening to a line, not once for all.
- Changing speed changes loudness by up to 4 dB. The server has no audio tools: look first at what Fish offers for loudness.
- Two recognisers found 2 lines of 533 that needed a second take. A person still has to listen.

## Order
1, 2, 3 and 8 together; then 5 and 6; then 4; then 7. Each with tests before the next. A paid test is one short section, with its own approval.
