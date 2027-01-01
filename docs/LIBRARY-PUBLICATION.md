# Importing and publishing the Library for the pilot

_1 January 2027. Plan; nothing is imported. Details of the tool: `LIBRARY-IMPORT.md`. Packages, keys and recordings never go into this public repository._

**Rule: an item reaches students only after a person has read it with its key, and heard its recording from start to end. Everything else stays a draft.**

## What the system enforces
- The import only ever makes drafts. It has no way to publish and refuses production.
- An imported item cannot be published before "reviewed", nor after anything in it changed since, a recording included.
- A draft cannot be seen by centres or set as homework.
- **Not enforced: that the reader is somebody else than the importer, and that they really read it.** The signed list below is for that.

## Order
| | Do | Who | Passed when |
|---|---|---|---|
| 1 | `check` on every package, offline | Who has the files | "the packages are right" |
| 2 | The release is on staging and has passed | CTO | Its own go-ahead |
| 3 | `plan --staging`, `import --staging --hold list.txt`, `verify --staging` | Platform admin | Everything a draft; as in the packages |
| 4 | Readers work through a batch: 25 texts or 5 tests (`scripts/library-batches.mjs` makes `review.csv`) | Academic lead | Signed for each item: key, text our own, level, recording heard |
| 5 | In Jamy: **Mark as reviewed**, then **Publish**, only the signed items | Platform admin | `supabase/queries/library-publication.sql` has no STOP |
| 6 | Set one item of each kind as homework in a `qa-` centre, as a student on a phone | A person | Right marks; no answers before the mentor shows them |
| 7 | Production: the same | | **Not possible yet**, see below |

**First batch for the pilot,** instead of everything: what the pilot's groups need in January (their levels), one Reading and one Listening test. The rest follows in batches during the pilot; no release is needed for it.

## Open
1. The importer refuses production on purpose. After staging has passed, either the same files are imported on the page `/platform/library` (texts; recordings cannot be added there), or the tool gets a production mode with its own approval.
2. What centres already see on production was written in Jamy before there was a review (`look` in the query). Somebody has to say who read it, or hide it, before the pilot.
3. Nobody presses "Record again" or "Write with AI" on an imported item: it is paid, and the finished recording is lost.
