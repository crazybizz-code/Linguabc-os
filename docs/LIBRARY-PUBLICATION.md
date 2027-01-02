# Importing and publishing the Library for the pilot

_1 January 2027. Plan; nothing is imported. Details of the tool: `LIBRARY-IMPORT.md`. Packages, keys and recordings never go into this public repository._

**Rule: an item reaches students only after a person has read it with its key, and heard its recording from start to end. Everything else stays a draft.**

## What the system enforces
- The import only ever makes drafts. It has no way to review or publish.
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
| 7 | Production: see below | CTO and platform admin | Its own written approval |

**First batch for the pilot,** instead of everything: what the pilot's groups need in January (their levels), one Reading and one Listening test. The rest follows in batches during the pilot; no release is needed for it.

## Production
Only after the release (up to 0114, with its app) is on production and stable, and the same packages have passed steps 3 to 6 on staging. The tool is not part of the release: it runs from its own commit, and `src/` and the migrations there are those of the release.

**0. Similar texts:** `check --similar similar.csv <packages…>`; a person answers for each pair (`LIBRARY-IMPORT.md`).

**1. Approve in writing:** the package number that `check` prints (it stands for every text, key, file and held recording), the full commit of the tool, who and when. Another file or another `--hold` list is another number and needs another approval.

**2. On the computer with the packages**, in a clean checkout of exactly that commit:
```bash
git status --short && git rev-parse HEAD && npm ci
```
```bash
export NEXT_PUBLIC_SUPABASE_URL=https://qycffcuuavtlojkxrkiz.supabase.co
read -r NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
export LIBRARY_APPROVED="<who, when>" LIBRARY_DIGEST=<package number> TOOL_COMMIT=<full commit>
```
**3. Plan.** Signs in and asks the database about every item. It makes no item and stores no file; the result of each check is kept in the history on production.
```bash
node --no-warnings scripts/library-import.mjs plan --production --hold hold.txt --similar similar.csv <packages…>
```
**4. Backup**, restored and checked, not older than 6 hours:
```bash
export BACKUP_VERIFIED="<who, when, sha256>" BACKUP_AT=<time in its name, as 20270102T180000Z>
```
**5. Import**, within a day of the plan. It asks to type `PRODUCTION <items> <first 8 of the number>`:
```bash
node --no-warnings scripts/library-import.mjs import --production --hold hold.txt --similar similar.csv <packages…>
```
**6. Compare:**
```bash
node --no-warnings scripts/library-import.mjs verify --production --hold hold.txt <packages…>
```
**7.** People review and publish on Jamy's pages, as in steps 4 and 5 of the table. Then `supabase/queries/library-publication.sql` must have no STOP.

- **Broken off** (connection, closed computer): the same command again. What is there is recognised.
- **STOP or WRONG:** go on only when the reason is understood. Never change `SHA256SUMS`, a manifest or the log.
- **Way back:** nobody reviews meanwhile; a fresh backup as in 4, then `undo --production <log file>`. It asks for `PRODUCTION UNDO <drafts> <first 8>`.

The tool stops by itself when: the address is not exactly production's; the key is a secret one or of another project; the server that answers signs with another name; the account is not a platform admin; anything of the approval is missing or about other files; there is no plan; a draft would be changed without `--update`; a pair of similar texts has no answer of a person.

## Open
1. The tool has not met the real packages in its new form, staging or production: `check` on all packages and a run on staging come first.
2. What centres already see on production was written in Jamy before there was a review (`look` in the query). Somebody has to say who read it, or hide it, before the pilot.
3. Nobody presses "Record again" or "Write with AI" on an imported item: it is paid, and the finished recording is lost.
