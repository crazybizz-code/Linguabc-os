# Sprint A2: one assessment engine with Jamy rubrics (plan)

_Prepared 17 December 2026, after P2._

**Status, 23 December 2026: A2.1–A2.4 and most of A2.7 are built** on `claude/optimistic-bardeen-qwe4ae` (`docs/ASSESSMENT-ENGINE.md`, "Rubrics, task types and versions"). Differences from this plan:
- Rubric set `1.1.0`, not `1.0.0`: anchors for all bands 0–9, plus a "writing practice" rubric for ordinary homework.
- Provenance is **not** in `items`: `app.clean_assessment_item` (0078) drops unknown keys. It is encoded in `prompt_version`.
- Criterion bands stay in halves (D2 not applied), and rounding stays as it was (D1a).
- `create_custom_assignment` drops `task`, and also `marks` and `max_seconds`. **0080 must keep all three.** Until then `task` is also stored as a tag in `options`.
- Not built: the Task 1 picture (A2.3), calibration (A2.8). Built in step 2: one engine for "Draft with AI" (A2.6) and migration 0080 (written and tested, **not applied**). 0080 pins releases and fixes homework fields; the separate provenance columns of A2.5 were not needed (the stamp and the pin carry them), and its per-task criterion check in SQL is still open.

**Baseline:** `claude/stoic-curie-fiw0cm`, the A1 engine (0078). It is the only pipeline with a database, a durable queue, budgets, batching, release history and tests at every level.
**Source of improvements:** `claude/happy-hawking-bl37xq` (`04fb182`). It has Jamy-authored rubrics, task-aware criteria and labelled scoring policies, but no queue, schema or budget.
**Rule:** one engine. Nothing from `happy-hawking` comes in as a second runner. Its rubric and policy *content* moves into A1's prompt, validation and SQL layers.

## 1. What is wrong today (on the baseline)
| # | Problem | Where | Effect |
|---|---|---|---|
| 1 | **Two AI marking paths.** The A1 pipeline (worker, `retry_assessment`) and the old manual "Draft with AI" button (`src/lib/ai/writing-feedback.ts`, `speaking-feedback.ts`, called from `homework/[id]/ai-actions.ts`). | `review.tsx` offers both | Different prompts, criteria rules and metering. The manual path claims AI requests from the user's session. `docs/ASSESSMENT-ENGINE-COMPARISON.md` said they were already one; that is not so. |
| 2 | The prompt says *"Use the public IELTS band descriptors"* | `src/lib/assessment/prompt.ts` | Conflicts with the 15 December content decision (Jamy-authored rubrics only). |
| 3 | No task types. Every written answer is "Task Response" (TA optional); every spoken answer is marked alone. | `prompt.ts`, `validate.ts`, 0078 SQL check | Academic Task 1, General Task 1 and Task 2 use the wrong criterion; there are no Part 1–3 notes. |
| 4 | No provenance on results (rubric, version, policy, calibration status) | `submission_assessments` | A result cannot be explained after a rubric changes. |
| 5 | Rounding differs between the branches (see D1) | `score.ts`, `validate.ts`, 0078 vs `happy-hawking` `scoring.ts` | Up to a quarter band apart on the same criteria. |

## 2. Founder decisions needed before coding
| | Question | Options | Recommendation |
|---|---|---|---|
| D1 | How a task band is made from its criteria | (a) mean rounded **down** to the half band (A1, enforced in SQL); (b) nearest half band, .25 and .75 up (`happy-hawking`, the published rule for the *overall* score) | Keep **(a)** until the calibration study. It never over-estimates, and it is already enforced in Postgres. Record it as a Jamy policy, re-decide with data. |
| D2 | Criterion bands: whole only, or halves too | A1 accepts halves; `happy-hawking` policy is whole bands | **Whole bands.** Tighten the SQL check in the A2 migration. |
| D3 | A full Writing result from Task 1 + Task 2 | `happy-hawking`: Task 2 ×2, Jamy policy | Accept as a **display-only** combined band in the result. The homework score stays per question (0078's `assessment_score`). |
| D4 | One Speaking part alone | `happy-hawking` flags it as less reliable | Accept: flag `single_part`. No combined speaking band from one part. |
| D5 | Migration number | next free after 0079 | **0080**, if the co-founder has not taken it. Confirm before writing. |

## 3. Work items
**A2.1 Rubrics (pure TypeScript, no schema)**
- Bring in `happy-hawking`'s `src/lib/assessment/rubrics.ts` unchanged in content: versions `1.0.0`, `calibration: "uncalibrated"`, `provenance: "Jamy-authored"`.
  - Rubric ids: `jamy.writing.academic-t1`, `jamy.writing.general-t1`, `jamy.writing.t2`, `jamy.speaking`.
  - Each has criteria, look-for lists, anchors for bands 4–8, task notes and minimum words.
- Port its rubric tests into `tests/ts/assessment.test.mjs`: criteria per task, pronunciation needs audio, versioning.
- **Do not take:** its `engine.ts` (it meters through `finish_ai_request` from the user session, a cost hole A1 closed), `core.ts` as a runner, or its rewrite of `ai-actions.ts`.

**A2.2 Task type on questions**
- Add `Question.task?` (`writing_academic_t1 | writing_general_t1 | writing_t2 | speaking_p1..p3`) to `src/lib/questions.ts`.
- Add a selector in the writing and speaking question editors (manual, AI-draft and library editors).
- Keep `inferTask()` as a fallback. A guessed task is stored as `task_guessed: true` and shown to the mentor.

**A2.3 Prompt from the rubric** (`src/lib/assessment/prompt.ts`)
- `writingPrompt` / `speakingPrompt` take the rubric and build the criteria, look-for lists, anchors and task notes into the system prompt.
- Remove the "public IELTS band descriptors" line. Keep A1's nonce fence and injection heuristics as they are.
- Academic Task 1: the chart or table goes in as `<task_visual>` text (or an image, if the model supports it). With no visual, flag `visual_missing`.
- Bump `PROMPT_VERSION` to `assess-2027-01.1`.

**A2.4 Validation** (`src/lib/assessment/validate.ts`)
- The expected criterion set comes from the rubric: TA for Task 1, TR for Task 2, FC/LR/GRA/PR for speaking.
- Snap criterion bands to the D2 step. The task band follows the D1 rule, from one shared function used by both the worker and the preview.
- Pronunciation without audio gives no pronunciation and no speaking band. This adds to the existing `no_audio` flag.
- Under the minimum word count: flag `too_short` (already exists). No automatic penalty.

**A2.5 Migration 0080 (needs approval; nothing applied without it)**
- `app.band_from_criteria(bands numeric[], rule text)`: one SQL function for the D1 rule, used by `assessment_save` and the mentor override check.
- Per-item criterion set check, by `task` (TA or TR; four speaking criteria), replacing 0078's "four criteria" check. D2 step check.
- Provenance on `submission_assessments`: columns `rubric_ref text` (`id@version`), `scoring_policy text`, `calibration text`, `prompt_version text`; per item, `task` and `task_guessed`. Old rows keep nulls (they were made before rubrics).
- Rollback file and a schema-equality test (like 76e and 77c), SQL section §78, `PROD_SHAPE=1` run.

**A2.6 One engine for both workflows**
- The review dialog's **"Draft with AI"** calls `retry_assessment` (the A1 queue, the service-role worker, plan budgets, idempotent release). The draft appears in the existing assessment panel; the mentor edits and releases it through `release_assessment`.
- Delete `src/lib/ai/writing-feedback.ts`, `speaking-feedback.ts`, and the `draftFeedback` / `draftSpeakingFeedbackFor` actions, with their `claim_ai_request('feedback' | 'speaking')` metering.
- Optional: run the worker once right away for a manual request (the "head start") so the mentor waits seconds, not a cron minute.
- Result: one prompt, one validator, one SQL check, one budget, whether the trigger was a hand-in or a mentor's click.

**A2.7 Screens**
- Mentor review and the student result show per-criterion bands with the rubric's criterion names, the task type, and "Practice estimate, not an official IELTS score."
- Provenance line for staff: rubric `id@version` · prompt · model · calibration status.
- Uzbek and Russian for every new string.

**A2.8 Calibration (gate for auto-release)**
- Re-run `scripts/assessment-calibration.mjs` with the Jamy script set in `docs/CALIBRATION.md`. That means Academic Task 1 with visuals, General Task 1, Task 2, and speaking recordings with consent, double-marked by two teachers.
- Record agreement per criterion and per task. Re-decide D1 and D2 with the data.
- A rubric moves to `pilot` or `calibrated` only in a **new version**.
- No centre gets `auto_release_allowed` before this is done.

## 4. Tests to add
- Unit: rubric criteria per task; prompt built from the rubric, with no "public descriptors" text; validation per task (TA vs TR refused when wrong); D1 and D2 rules identical in TS and SQL (shared fixtures); pronunciation needs audio; provenance fields.
- SQL §78: criterion set per task; the D2 check; `band_from_criteria` against the same fixtures; old rows unaffected; rollback equals 0079.
- Concurrency: a manual "Draft with AI" during an automatic job gives one job (the existing 76b/76c pattern).
- Signed-in E2E: extend `assessment-qa.mjs` with an Academic Task 1 question (with a visual), a General Task 1 question, a Task 2 question and a Speaking Part 2. Check the criterion names on screen, and that "Draft with AI" goes through the queue.

## 5. Order and size
1. A2.1 + A2.2 + A2.3 + A2.4: TypeScript only, about 2 days, mergeable without a migration (the provenance goes into `items` jsonb until A2.5).
2. A2.6: about 1 day. It removes the second path.
3. A2.5: about 1 day plus approval.
4. A2.7: about 1 day.
5. A2.8: depends on teacher availability; it gates auto-release, not the merge.

## 6. Shared files (coordinate with the co-founder)
`src/lib/questions.ts`, the question editors under `src/app/(staff)/homework/new/`, `src/app/(staff)/homework/[id]/{review.tsx,ai-actions.ts}`, `src/i18n/{uz,ru}.ts`, `src/lib/supabase/database.types.ts`, `supabase/tests/10_access_and_flows.sql`, and the migration number (D5).
