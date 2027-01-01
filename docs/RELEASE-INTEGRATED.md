# Integrated release: Library (0106–0110) and mentor's approval (0111)

> **1 January 2027:** the release is now 0106–0112 (branch `claude/pilot-full-library`) with 0114 (login guard) and 0115 (student logins), each with its own approval ([numbers](MIGRATION-NUMBERS.md)), and with the mobile, session, date and sign-in fixes. On staging `scripts/staging-release.sh apply dates` comes after `apply approval` and `apply guard` and `apply logins` after that; the way back starts with `undo 0115`. Backup: `scripts/full-backup.sh make staging`. Production: `RELEASE-PRODUCTION.md`. The Library's content: `LIBRARY-PUBLICATION.md`. The commits below are the older ones.

_31 December 2026. **Prepared and rehearsed on this computer only. Nothing here has been applied to staging or production, deployed or merged, and no paid call was made.** This page is the one order for everything after C9. `LIBRARY-RELEASE.md` keeps what the Library changes for people, the phone list and the Library's files; `RELEASE-JANUARY-4.md` keeps C0–C9, Telegram, the AI beta and the go/no-go list. Where the order differs, this page is right._

## The commits
| | Commit | Contains |
|---|---|---|
| **Approved base** | `073f224` | 0083–0105 without 0093. **Not changed by anything here** |
| Its runbook, for C0–C9 | `claude/lucid-dirac-r9vn8j` (`be39c03`) | The same app and migrations, with the gates |
| Library | `claude/brave-cori-roxrlj` (`63e45e4`) | 0106–0110. After `d20e903`, the head named in `LIBRARY-RELEASE.md`, it adds the package importer and the exam's reading times in recording scripts; no migration |
| Approval | `claude/intelligent-fermat-28ety8` (`066a977`) | 0111 |
| **Integrated app and migrations** | `c07ce8e`, branch `claude/integration-library-approval` | All of it. Later commits on the branch are documents and tests only |

This has to print nothing, before every step below and before the deployment:
```bash
git diff --stat c07ce8e HEAD -- src public supabase/migrations supabase/rollback package.json package-lock.json next.config.ts vercel.json
```

## The order
| | What | On which branch | Starts when |
|---|---|---|---|
| **A** | C0–C9: the approved base on staging | **`claude/lucid-dirac-r9vn8j`**, not this one | G1–G7 (`RELEASE-JANUARY-4.md`) |
| **B** | S0–S9: 0106 → 0111 and the integrated app on staging | This one | C9 signed, a new backup, the founder's written go-ahead |
| **C** | P0–P7: production, 0078 → 0111 in one evening | This one | S9 signed, production's own backup, its own go-ahead |

A needs nothing from this page. The CTO can finish it without waiting for B, and B changes nothing in it.

**The migrations go in one order: 0106, 0107, 0108, 0109, 0110, 0111.** 0093 stays out. The release script refuses `approval` before `sets`. (0111 first and the Library after it leads to the same database, tested, but the script here does not offer it.)

## Which app on which database
| App | on 0105 | on 0108 | on 0110 | on 0111 (all) | on 0105 + 0111 |
|---|---|---|---|---|---|
| Base `073f224` | **yes** (approved) | no | no | no | only while the site is closed |
| Approval only `066a977` | no: marks by criterion are not saved | no | no | no | **yes**: fallback 1 |
| Library "answers only" `7769294` | no | **yes** (tested 29 December) | yes (tested 29 December) | only as a stand-in for hours | no |
| Whole Library `63e45e4` | no | no | **yes** | only as a stand-in for hours | no |
| **Integrated** `c07ce8e` | no | no | no: marks by criterion are not saved | **yes: the release** | no |

- **Database first, then the app.** The integrated app calls `correct_assessment`, which only 0111 has.
- The older Library apps work on 0111, but their form still rounds each Speaking criterion. An untouched "Use these marks" can store a changed band as the mentor's own. They may stand in for hours, not for the pilot; meanwhile mentors don't approve AI marks for Speaking.
- "no" also means: not tested, and not to be tried on staging.

## Backups
| | When | What | Passed when |
|---|---|---|---|
| **B1** | Before C0 | Gate G3 | Closed. Good only for A |
| **B2** | After C9, before S0 | Staging: database, **files** and Vault | `== VERIFIED` on the CTO's Mac and the founder's computer, the same SHA-256 |
| **B3** | At P1, after production is closed | Production: database, **files** and Vault, with a restore into an empty database elsewhere | The same, and the row counts written down |

- Nobody signs in or works between the backup and the end of the step. Staging's jobs change rows at 03:20, 05:00, 06:00 and 09:00 Tashkent: make the backup after 09:05 and finish the same day.
- `scripts/staging-backup.sh` holds the database only, not Storage or Vault. B2 is made the way of G3, which held both.
- Backups hold personal data: never in this repository, a chat or a cloud session.

## B: the run on staging
Staging is closed for about half an hour (S0–S4). The CTO's Mac, this branch, `psql` 17, `python3`, Node 22.
```bash
read -rs STAGING_DB_URL; export STAGING_DB_URL; export BACKUP_VERIFIED='who, when: B2, both VERIFIED'
```

| | CTO runs | Passed when (Claude reads staging and says "go on" or "stop") |
|---|---|---|
| **S0** | `scripts/staging-release.sh check` | `staging stands at 0105`, `exactly our text`; 101 migrations, 0093 absent; no row changed since B2; no job running |
| **S1** | `scripts/staging-release.sh apply answers` | 0108; no table lost a row |
| **S2** | `scripts/staging-release.sh apply sets` | 0110; no table lost a row; bucket `library-files` is private |
| **S3** | `scripts/staging-release.sh apply approval` | 0111, 107 migrations; no table lost a row; `check` still says `exactly our text` |
| **S4** | Claude deploys this branch's head, after the check above has printed nothing, to `linguabc-os-staging` | Ready; the site answers; no errors. **Write down the deployment of C6: it is the way back** |
| **S5** | The five walks below | All pass; no AI request was added |
| **S6** | The two proofs below | `BUDGET PROTECTION PASSED`, `MENTOR APPROVAL PASSED` |
| **S7** | Telegram and email, C8 once more | The links open `https://staging.jamy.space` and work once |
| **S8** | iPhone and Android: L5 in `LIBRARY-RELEASE.md` | Every box ticked, signed |
| **S9** | A mentor and an academic manager mark one Speaking and one Writing homework by hand; the student's and the parent's pages show the same band | Signed. **Then the go or no-go for production** |

S5, with staging's three Supabase values in the terminal, **one after another**: `library-sets-qa.mjs` counts AI requests in the whole database, so nothing else may run beside it.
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
S6. Both run in one transaction that is rolled back; they need the centre that `staging-qa.mjs` made:
```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_budget.sql
```
```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_approval.sql
```
The Library's real packages are imported only after S9, with their own go-ahead, and reviewed by a person before anything is published.

## If something fails on staging
Stop. Nobody tries the same step again before the reason is known.

| Where | State | Then |
|---|---|---|
| Inside a migration, S1–S3 | That file changed nothing; the ones before it stay | Fix; or go back to 0105 with the commands below. The base app never left |
| S4, the build | The base app stands on 0111, which is not a pair | Fix the build, or go back to 0105. Staging stays closed |
| S5–S9 | The integrated app is on | A small fault: fix forward. Otherwise the way back |

**The way back, always in this order.** The walks of S5 leave Library sets, files and notes for teachers of their own on staging, so after S5 the database refuses at 0110, 0109 and 0108 until it is told that they are not needed. Rehearsed on a database full of the walks' work, with the approved base app on it afterwards.
1. Close staging. Promote the older deployment **first** (the one of C6).
2. If real sets were imported: export `library_sets`, `library_set_keys`, `library_imports`, `assignment_keys.staff_notes` and both Library buckets. Otherwise look that only the walks' sets are there (numbers 60–99 and 900–999).
3. The newest first. Each asks for the word STAGING:
```bash
scripts/staging-release.sh undo 0111
```
```bash
SETS_EXPORTED=yes scripts/staging-release.sh undo 0110
```
```bash
SETS_EXPORTED=yes scripts/staging-release.sh undo 0109
```
   This empties the notes and model answers that homework copied. It is the only line that deletes something:
```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -c "update public.assignment_keys set staff_notes = '{}' where staff_notes <> '{}'"
```
```bash
scripts/staging-release.sh undo 0108
```
```bash
scripts/staging-release.sh undo 0107
```
```bash
scripts/staging-release.sh undo 0106
```
4. `scripts/staging-release.sh check` says `staging stands at 0105`; `crm-audit.mjs` and `staging-qa.mjs` pass.

| Undo | Refuses while | What stays, what goes |
|---|---|---|
| 0111 | – | Every result, band and mark stays. The older form cannot show an uneven mark (6.17) made with 0111; the mentor chooses that criterion again |
| 0110 | a set or its homework uses files | With `SETS_EXPORTED=yes` it goes on: the files stay stored, closed until 0110 is back |
| 0109 | there are sets | Export them first, then the same. The sets go; homework keeps its own copy |
| 0108 | notes for teachers or model answers are stored | **Students see the whole key right after handing in again.** Who showed which answers is lost |
| 0107 | – | Everything stays |
| 0106 | – | Everything stays. A General Training test imported afterwards would count as Academic |

If an undo refuses for another reason, restore B2. After real use: fix forward, don't go back.

## If time runs out
**Cut-off: the evening of 2 January.** 3 January is for onboarding, not for migrations. This is the founder's decision:

| | Database and app | Has the approval fixes (P0) | Hides the answers | Tested |
|---|---|---|---|---|
| **Fallback 1: approval only** (recommended) | 0105 + 0111, app `066a977` | **yes** | no: students see the key after handing in; no article or podcast is published | 31 December, below |
| Fallback 2: answers only | 0108, app `7769294` | **no** | yes | 29 December |

Fallback 1 is recommended because the five faults were named P0 before the pilot. It is applied from its own branch, `claude/intelligent-fermat-28ety8`, whose script takes `apply approval` from 0105. If the Library follows later, the release script first needs a small change (its `answers` step starts only from 0105); the result is the same database.

No fallback saves the date if A itself has not passed: then the pilot moves.

## C: production
**Not possible today, see the blockers.** Production is expected at 0077, without 0029, 0030 and 0033. One evening, closed for about 30 to 45 minutes; the 33 migrations themselves take seconds.

| | Do | Passed when |
|---|---|---|
| **P0** | Settings (`RELEASE-GATES.md`, 17–25), written go-ahead, the time told to the centres | Signed |
| **P1** | Close the site; backup B3 | `== VERIFIED` twice, restored elsewhere |
| **P2** | Look, read only: the history, no job running, the numbers of centres, students, invoices, payments | Exactly 0001–0077 without the three; numbers written down |
| **P3** | 0078–0111 without 0093, one file for each transaction, with its line in the history | Each applied; no older table lost a row; students, prices, invoices and payments unchanged |
| **P4** | Deploy the integrated app | Ready, no errors |
| **P5** | The AI limit; library, speaking and follow-up AI off; no centre with automatic release; deleting uploads off; `pilot-readiness.sql` | As on staging; no STOP |
| **P6** | A person signs in as every role in a throwaway `qa-` centre and does one task each. Claude does not sign in to production | Signed |
| **P7** | Open. Watch errors and `ai_requests` for an hour | No errors, no request nobody expected |

**The way back of production.** Before anybody has worked with it: the old app first, then the 33 rollbacks, newest first (rehearsed), or B3. Once a centre has worked with it: fix forward; restoring B3 would lose their payments and attendance.

## Blockers
| | What | Who |
|---|---|---|
| 1 | C0–C9 have to pass (G7 is open) | CTO, founder |
| 2 | B2, and the written go-ahead for 0106–0111 with the integrated app. The approval of 29 December named 0106–0110 and the Library app, not 0111 | CTO, founder |
| 3 | iPhone and Android on staging | A person |
| 4 | **No release or backup script for production.** Both scripts refuse production's address on purpose; the 33 migrations were rehearsed by the test's own loop. A script with the same guards has to be written, rehearsed and approved | Founder's word, then Claude |
| 5 | Production's history (0077 expected) was never read for this release | CTO, read only |
| 6 | "Use these marks" on real AI marks is proved only with made-up ones. Real ones need the paid check (`RELEASE-JANUARY-4.md`) | Founder |
| 7 | The choice of fallback, and whether 2 January still leaves time for production. The older page planned production for 1 January | Founder |
| 8 | A person has to listen to every Library recording before it is published | Academic lead |
| 9 | Lawyer, consent, MyFamily's lists, and the rest of the go/no-go list | Founder |

## Evidence
31 December 2026, on this computer: a full local Supabase, a pretended AI, made-up people. Checks passed of checks made.

| | **Integrated on 0111** | Fallback 1: `066a977` on 0105 + 0111 | `63e45e4` on 0111 | `7769294` on 0111 |
|---|---|---|---|---|
| Sign-up to a released AI mark, every role (`assessment-qa`) | 46 | 46 | 46 | 46 |
| CRM audit | 27 | 27 | 27 | 27 |
| Roles, isolation, budget, a writing and a speaking test (`staging-qa`) | 32 | 32 | 32 | 32 |
| Role separation and P2 | 20 + 21 | 20 + 21 | 20 + 21 | 20 + 21 |
| Homework, five batches (CEFR A1–C2 in the fifth) | 81 | 81 | 81 | 81 |
| Library | 27 | 21, the older walk | 27 | 26, its own walk |
| Library sets and files | 25 | not in it | 25 | not in it |
| Mentor's approval | 21 | 21 | not in it | not in it |
| Speaking test and examiner | 9 | – | – | – |
| Supervised AI beta | 10 | – | – | – |
| AI protection: reloads, two tabs, the overall limit | 9 | – | – | – |
| Mocks | 11 | – | – | – |
| Recordings: MP3, M4A, WAV | 9 | – | – | – |
| Login portals; password recovery; active role; lead form | 23; 17; 6; 11 | – | – | – |
| `staging_budget.sql`, `staging_approval.sql` | PASS | – | – | – |

- **Database suite** (`supabase/tests/run.sh`, all parts): PASS. **TypeScript tests:** 455 of 455. Types, lint and build: no errors.
- **Production's shape** (0077): 33 migrations, no older table lost a row, students and money unchanged; backup, restore into an empty database, every table equal; 33 rollbacks back to exactly the start. **PASS**
- **Staging's shape** (0082), with the release script itself: forward to 0111, back to 0082, forward again; every step's schema exact. **PASS.** Refusals (production's address, no backup, wrong order, changed files): **PASS**
- **The way back after real use of the walks:** 0111 → 0105 on their database, then the approved base app: `staging-qa` 32 of 32, CRM audit 27 of 27.
- Not covered here: Safari, real phones, real email and Telegram, a real AI mark, staging's and production's own data.
- When repeating the walks: the homework, beta, recording and mock walks need the database for themselves, right after `assessment-qa`; `recovery-qa` not within 30 seconds of another walk; `library-sets-qa` alone.
