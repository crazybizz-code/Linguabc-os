# Migration numbers 0112 to 0114

Nothing is renumbered, and nothing here is applied anywhere. **The CTO confirms the order before staging.**

| Number | What | Needs | Came from |
|---|---|---|---|
| 0106–0112 | Full Library, mentor's approval, the centre's own day | 0105 | `claude/pilot-full-library` (`5b88ee6`) |
| 0113 | Student logins | 0112 | `claude/student-logins` (`aabe302`) |
| 0114 | Login guard | 0112; not 0113 | `claude/login-guard` (`bef40ff`) |

**1 January 2027, the founder:** all of them in one release candidate. So the order is the order of the numbers: 0112, 0113, 0114. The earlier proposal (0113 stays empty, logins become 0115 later) was for a release without student logins and no longer applies.

- Staging: `staging-release.sh apply logins`, then `apply guard`. Each has its own approval. `guard` starts only at 0113.
- Production: `production-release.sh apply` goes from 0078 to 0114, without 0093.
- Way back: `undo 0114`, then `undo 0113`, `undo 0112` and so on. 0113 refuses while student logins are in use (`docs/STUDENT-LOGINS.md`).
- The app of this release goes on without 0114, and says "Logins aren't available yet" without 0113.

**If 0113 is not approved:** the release without it is `claude/login-guard` (`bef40ff`), which goes from 0112 to 0114. Once 0114 is applied that way, 0113 may not be added under its old number: it becomes 0115. So decide about 0113 before 0114 is applied anywhere.
