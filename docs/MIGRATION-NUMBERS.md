# Migration numbers 0112 to 0115

For the CTO's decision. Nothing is renumbered, and nothing here is applied anywhere.

| Number | What | Branch on GitHub | In this release |
|---|---|---|---|
| 0106–0112 | Full Library | `claude/pilot-full-library` (`5b88ee6`) | yes |
| 0113 | Student logins | `claude/student-logins` (`aabe302`) | **no** |
| 0114 | Login guard | `claude/login-guard` | yes, with its own approval |

The release scripts go by number, lowest first, and only forward. The guard is needed first, and has the higher number.

**Proposed: 0113 stays empty.** The release goes from 0112 to 0114. Both files on GitHub keep their numbers and texts. When student logins are released later, that branch moves its file to **0115** in a commit that says so, with a line here. A number then never means two different things.

**Not proposed: swapping them** (guard 0113, logins 0114). It works, because neither is applied. But everybody who has looked at the two branches would have seen each number with another meaning, and a checkout of an old branch would put the wrong file in.

What the scripts do now:
- `staging-release.sh apply guard` applies 0114 and starts only at 0112. `production-release.sh` goes to 0114.
- Both stop when the checkout holds a 0113, or when the database has one.
- Way back: `undo 0114`, then `undo 0112` and so on. The app goes on without 0114.

**If the CTO decides otherwise,** only the scripts, the file name and its rollback change; then all rehearsals run again.
