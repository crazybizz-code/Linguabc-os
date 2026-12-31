# Library release: General Training, sets, files (0106–0110)

_29 December 2026. **Accepted by the founder as locally tested; the target is the whole extension in the 4 January pilot.** Nothing is applied, deployed or merged, and no paid call was made. It is separate from the approved staging release (0083–0105 without 0093, app `073f224`), which it does not change. **New features are frozen**: only faults, release work, content and onboarding._

> **Since 31 December the order, the commits, the backups, the way back and the fallback are in `RELEASE-INTEGRATED.md`**, together with 0111. This page keeps what the Library changes for people, the phone list (L5) and its files.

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
- **Students' own practice is closed.** Until 29 December it was open for every published article and podcast, and told a student which answers were right, even before a mentor set the article as homework. Now the database refuses it, the menu entry is gone, and a student reads an article or podcast of the Library only where a mentor put it into the course. In the approved release it is still open, so **no article or podcast is published on staging or production before 0108.**

## Order (founder, 29 December)
| | What | Passed when |
|---|---|---|
| 1 | The approved release, 0083–0105 without 0093, app `073f224` | `docs/RELEASE-JANUARY-4.md`, C0–C6 |
| 2 | Its app, roles, CRM, LMS and security | C7–C9 |
| 3 | A **new** full backup, database and files | `== VERIFIED` on two computers, the same SHA-256 |
| 4 | The founder's own go-ahead for 0106–0110 and the Library app | Written, after 3 |
| 5 | L0–L4 below | Every line passes |
| 6 | L5: a real iPhone and a real Android phone | Signed by the person who did it |
| 7 | Production | Its own backup and its own go-ahead |

## Two versions, and nothing in between
| | Database | App | Contains |
|---|---|---|---|
| **Whole Library** (the target) | 0110 | the head of `claude/library-general-training`, fixed as a commit number at the go-ahead | Everything |
| **Answers only** (if time runs out) | 0108 | commit `7769294` | 0106–0108: answers shown by the mentor, General Training, practice closed. No sets, no files |

Both pairs are tested, see Evidence. **The whole Library's app never goes onto 0108.** The smaller app also works on 0110, so if the bigger app fails after step `sets`, the smaller one can stand in without touching the database.

**When to decide (approved by the founder on 29 December):** if the whole Library has not passed staging by the evening of **2 January**, the pilot gets "answers only". Its migrations still wait for the written go-ahead. 3 January is for onboarding, not for migrations.

## The run on staging
Staging is closed for about half an hour. The CTO's Mac, as in the first release, on this branch.

| | Do | Passed when |
|---|---|---|
| **L0** | `scripts/staging-release.sh check` | `staging stands at 0105`, exactly our text; no row changed since the backup |
| **L1** | `scripts/staging-release.sh apply answers` | At 0108; no table lost a row |
| **L2** | `scripts/staging-release.sh apply sets` (left out for "answers only") | At 0110; no table lost a row; bucket `library-files` is private |
| **L3** | Claude deploys the app that belongs to it | Ready; the site answers; no errors |
| **L4** | The walks below | All pass; no AI request was added |
| **L5** | The phones below | Every box ticked |

```bash
QA_BASE=https://staging.jamy.space node --no-warnings tests/e2e/domain-qa.mjs
```
```bash
QA_BASE=https://staging.jamy.space node --no-warnings tests/e2e/crm-audit.mjs
```
```bash
QA_BASE=https://staging.jamy.space QA_APP=C node --no-warnings tests/e2e/staging-qa.mjs
```
```bash
QA_BASE=https://staging.jamy.space QA_DB_URL="$STAGING_DB_URL" node --no-warnings tests/e2e/library-qa.mjs
```
```bash
QA_BASE=https://staging.jamy.space QA_DB_URL="$STAGING_DB_URL" node --no-warnings tests/e2e/library-sets-qa.mjs
```
The last one only for the whole Library. They refuse production and any mix of addresses. They import made-up material under numbers of their own (60–99 and 900–999), hide it at the end and take their "Jamy" person's rights away, so real content keeps its numbers. The five homework walks (`tests/e2e/homework/`) use a pretended AI and stay local; on staging `staging-qa.mjs` and `library-sets-qa.mjs` cover homework, marking and permissions without AI.

### L5: on each phone, iPhone (Safari) and Android (Chrome)
A mentor sets one homework with a picture, a PDF, a Word file and a recording (the kit's examples have them), and one Speaking homework.

- [ ] The picture is sharp, fits the screen and can be made bigger with two fingers
- [ ] The recording plays with sound, also after the screen was locked and opened again
- [ ] The PDF opens, and the way back leads to the homework with the answers still there
- [ ] The Word file opens or is saved
- [ ] A long answer can be typed: the keyboard hides neither the field nor the button
- [ ] Speaking: the microphone is asked for once, the recording is sent, the mentor hears it
- [ ] After handing in: the score, no right answers. After "Show the right answers": they are there
- [ ] There is no "Practice" in the menu
- [ ] An invitation, a recovery link from Telegram and one from an email each open `https://staging.jamy.space`
- [ ] The same once on mobile internet instead of Wi-Fi

## If something fails
Stop. A migration that fails has changed nothing; the ones before it stay.

| Where | Then |
|---|---|
| L1 | Fix, or `undo 0107`, `undo 0106`. The approved app never left |
| L2 | Go on with "answers only", or fix |
| L3, L4 with the whole Library | The smaller app on 0110 is a tested pair. Going back to `073f224`: that app first, then `undo` 0110 … 0106 |
| After real use | Fix forward. Hiding a set is the mild way |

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

## Evidence
29 December 2026, on this computer, with the final text of 0106–0110. Repeated on the exact commit before L0.

| | Whole Library on 0110 | App `7769294` on 0108 | App `7769294` on 0110 |
|---|---|---|---|
| Database suite, both shapes | PASS | PASS | – |
| Library walk (28) | PASS | PASS | PASS |
| Sets and files walk (26) | PASS | not in it | not in it |
| Homework walks (81) | PASS | PASS | PASS |
| Staging walk: roles, isolation, budget (33) | PASS | PASS | PASS |
| CRM audit (27) | PASS | PASS | – |
| AI and roles walk (46) | PASS | PASS | – |

- Release script, staging's shape, 0082 → 0110 → 0082 → 0110: **PASS**, each step's schema exact, no table lost a row.
- Production's shape, 32 migrations there and back: **PASS**.
- The Library walks ran against the local stack only. **Staging, iPhone and Android: BLOCKED** until steps 1–4 of the order.
