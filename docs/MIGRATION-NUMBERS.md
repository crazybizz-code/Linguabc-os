# Migration numbers 0112 to 0115

**Decided by the CTO on 1 January 2027, as reported by the founder: 0106–0112, then 0114, then 0115. 0113 stays unused for good.** Nothing here is applied anywhere yet; each step has its own approval.

| Number | What | Needs | Came from |
|---|---|---|---|
| 0106–0112 | Full Library, mentor's approval, the centre's own day | 0105 | `claude/pilot-full-library` (`5b88ee6`) |
| 0113 | **Unused.** Was the student logins' number on `claude/student-logins` (`aabe302`) and in `044f187`; neither was applied anywhere | | |
| 0114 | Login guard, byte for byte as reviewed in `bef40ff` | 0112 | `claude/login-guard` (`bef40ff`) |
| 0115 | Student logins: the text of the old 0113 with the number changed, nothing else | 0112 (the guard has to be there first because the scripts go by number) | `claude/student-logins` (`aabe302`) |

- **Staging:** `staging-release.sh apply guard` (starts at 0112), then `apply logins` (starts at 0114).
- **Production:** `production-release.sh apply` goes from 0078 to 0115, without 0093 and 0113: 36 files.
- **Way back:** `undo 0115`, `undo 0114`, `undo 0112` and so on. 0115 refuses while student logins are in use (`docs/STUDENT-LOGINS.md`).
- Both scripts stop when the checkout holds a 0113 file, as in `bef40ff`. So a checkout of an older branch can't be released by mistake.
- The app of this release goes on without 0114, and says "Logins aren't available yet" without 0115. So the release can stop after 0114.

## 0033 (Telegram on a timer)
The file has been in the repository since November and **stays out of this release**, with 0029, 0030 and 0093.

- **Staging:** not in its history (read on 1 January 2027). The script never applies it.
- **Production:** expected not to be there (`RELEASE-V1.md`), but nobody has read production's history since. `production-release.sh check` stops if it finds 0033, and changes nothing. That is rehearsed.
- **If the CTO's check does find it there:** the 36 migrations also apply on a database with 0033, and go back, without touching it (`NOT_ON_PROD='0029|0030' rehearse_production.sh`). Then `0033` is taken out of `NOT_THERE` in the production script, in a new commit, with the rehearsals run again. Never delete the line from the history.
