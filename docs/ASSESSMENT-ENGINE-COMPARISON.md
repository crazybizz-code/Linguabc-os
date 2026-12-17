# Assessment engines: `stoic-curie` (A1, baseline) vs `happy-hawking`

Read-only comparison, 16 December 2026. Nothing from `claude/happy-hawking-bl37xq` was merged. Founder decision: `claude/stoic-curie-fiw0cm` and its A1 engine are the baseline.

## Summary
- **Keep A1 as the only pipeline.** It is the only one with a database, a durable queue, budgets, batching, release history and tests at every level. `happy-hawking` is a pure TypeScript core for the manual "Draft with AI" button. It has no queue, tables or budget.
- **Port from `happy-hawking`, into A1's prompt layer (not as a second engine):**
  1. **Jamy-authored, versioned rubrics** (`src/lib/assessment/rubrics.ts`). They are independently written, carry a calibration status, and state that they are not official descriptors. A1's prompt says *"Use the public IELTS band descriptors"*, which conflicts with the 15 December content decision recorded on that branch. **This is the most important item.**
  2. **Task awareness:** Academic Task 1 (with the visual as text or an image), General Training Task 1, Task 2, and Speaking parts 1 to 3, each with its own criterion set (TA vs TR). A1 marks every written answer as Task Response (TA optional) and every spoken answer on its own.
  3. **Pronunciation only from audio:** no recording means no pronunciation and no speaking band, whatever the model says.
  4. **Provenance on every result:** engine, rubric `id@version`, prompt, scoring policy, model, calibration status, `official: false`.
  5. **A labelled scoring policy:** published facts are kept apart from Jamy policies (Task 2 ×2, rounding), all in one place.
- **Decide before porting:** band rounding. A1 rounds a criteria mean *down* to the half band, and Postgres enforces it (`validate.ts`, `0078`). `happy-hawking` uses the published overall-score rule (.25 up, .75 up) for task averages too. One rule must apply in TypeScript and SQL. The calibration study (`docs/CALIBRATION.md`) should settle it.
- **Do not take:** `happy-hawking`'s `engine.ts` metering (it calls `finish_ai_request` from the user session, which A1 revoked on purpose because it was a cost-accounting hole), its rewrite of `ai-actions.ts`, or its deletion of `writing-feedback.ts` / `speaking-feedback.ts`. Correction (17 December): A1 does **not** yet route both paths through one worker. The review dialog's "Draft with AI" still uses the old `writing-feedback.ts` / `speaking-feedback.ts`. Merging them into A1's queue is item A2.6 in `docs/A2-RUBRIC-PLAN.md`.

## Side by side
| Area | A1 (`stoic-curie`, 0078) | `happy-hawking` (`04fb182`) | Verdict |
|---|---|---|---|
| **Accuracy architecture** | Model proposes criteria; zod and Postgres re-check names, half bands and the mean; score computed in SQL (`app.assessment_score`); flags (`outlier`, `inconsistent`, `unverified_quotes`, `suspected_injection`, `too_short`, `no_audio`…) force mentor review | Model proposes criteria; bands snapped and totals computed in TS; quotes verified; task-specific criteria; pronunciation needs audio; provenance | A1's enforcement (in the database) is stronger; `happy-hawking`'s task model and rubrics are better. Combine them in A1. |
| **Queue reliability** | Durable jobs, pg_cron → pg_net dispatch, 240 s leases with renewal, fencing tokens, idempotent releases, retries with backoff, no partial finals, `answers_changed` cancel | None: synchronous call from the review dialog | A1 |
| **Budget enforcement** | Plans, per-day, per-month and USD budgets, reservation under an advisory lock, `price_unknown` hold; race-tested (76f) | Per-user rate limit through `claim_ai_request` / `finish_ai_request` from the client session | A1 (`happy-hawking`'s path re-opens the cost hole) |
| **Batch processing** | ≤ 6 answers per claim, per-answer save, yield without spending an attempt, 150 s budget | One model call per task, in the request | A1 |
| **Database design** | `assessment_jobs`, immutable `submission_assessments`, append-only `assessment_releases`, composite `(id, center_id)` FKs, RLS, MFA policy, retention cron, rollback file tested | No schema; it proposes an `assessments` table | A1 |
| **Security** | Nonce-fenced student text, injection heuristics (en/uz/ru), service-role worker limited to definer RPCs, answer keys never sent to the AI, cost usage written server-side | Prompt fencing; uses the user's session for metering | A1 |
| **Rubric and prompt quality** | Generic examiner prompt that relies on the "public IELTS band descriptors"; no task types | Jamy-written criteria with *look for* lists and band anchors 4–8, task notes, minimum words, versioned and uncalibrated | `happy-hawking` (port it) |
| **Test coverage** | Unit (`assessment`, `calibration`), SQL §76, concurrency and rollback (`22_…sh`), DB e2e (9), signed-in e2e (36/36, re-run with P2: 36/36) | 13 unit tests (rounding, criteria per task, weighting, pronunciation, fencing, provenance) | A1; carry the 13 tests over with the rubrics |
| **Migration conflicts** | `0078_assessment_engine` | None (no migration) | No SQL conflict. Code conflicts: `ai-actions.ts`, `review.tsx`, the deleted `*-feedback.ts`, and `src/lib/assessment/engine.ts` (same path, different content) |

## Suggested port (a separate sprint, after P2)
Superseded by the detailed plan in `docs/A2-RUBRIC-PLAN.md`.

1. Copy `rubrics.ts` (and its tests) into A1 as `src/lib/assessment/rubrics.ts`. Add `Question.task` to the question editors.
2. Build A1's `writingPrompt` / `speakingPrompt` from the rubric. Drop the "public descriptors" line. Bump `PROMPT_VERSION`.
3. Extend `validate.ts` and `0078`'s SQL check to the task's criterion set (TA or TR). Agree one rounding rule (see above) in a new migration.
4. Store rubric id, version and calibration status with each `submission_assessments` row (a column, or inside `items`).
5. Re-run `scripts/assessment-calibration.mjs` before any centre gets `auto_release_allowed`.
