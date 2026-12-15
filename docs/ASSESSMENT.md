# Academic assessment engine (Writing and Speaking)

Founder decision, 15 Dec 2026: Jamy uses its own rubrics, written independently and versioned, and one shared engine for manual and automatic assessment. **Sprint A1 stays open** until calibration and staging pass (see the end of this file).

## Content rules
- Rubrics, prompts and any calibration datasets use **Jamy-authored text only**.
  - No official IELTS band descriptors, sample answers, questions or examiner comments, unless that use is authorised.
  - Criterion *names* (Task Achievement, Coherence and Cohesion, …) are public names of what is assessed.
  - Descriptions and anchors are Jamy's wording. They were reworded on 15 Dec to stay clear of well-known descriptor phrasing.
- Questions and evaluation materials are original IELTS-style content.
- Every result is a **practice estimate**: the provenance always has `official: false`.
  - The UI states this under every AI draft ("not an official IELTS score").
  - No agreement or accuracy figure may be quoted until it has been measured (see Calibration).

## Code
| File | Holds |
|---|---|
| `src/lib/assessment/rubrics.ts` | Versioned rubrics (`id@version`, `calibration` status). The task type of a question (`Question.task`), and a labelled guess from the wording when it's missing. |
| `src/lib/assessment/scoring.ts` | All band arithmetic. Deterministic; the model never supplies a total. |
| `src/lib/assessment/prompts.ts` | System prompt and JSON schema built from the rubric. `PROMPT_VERSION`. |
| `src/lib/assessment/core.ts` | Pure engine core: validates the model's output, computes bands, keeps only corrections that quote the student, adds warnings and provenance. |
| `src/lib/assessment/engine.ts` | Server runner: `assessWriting`, `assessSpeaking`. Every model call goes through a `Meter` tied to `claim_ai_request` / `finish_ai_request`, so both workflows hit the same AI limits. |
| `src/app/(staff)/homework/[id]/ai-actions.ts` | The manual workflow, through the engine. It replaces the old `writing-feedback.ts` and `speaking-feedback.ts`. |
| `tests/ts/assessment.test.mjs` | 13 tests: rounding (including ielts.org's published examples), criteria per task, Task 2 weighting, pronunciation-needs-audio, prompt fencing, provenance, warnings. |

## What it supports
- **Writing Task 1, Academic** (`writing_academic_t1`).
  - Task Achievement asks for an overview, key features and accurate figures.
  - The chart, table or diagram goes to the model as `<task_visual>` text (the assignment passage) or as an image.
  - Without a visual, the result says the figures could not be checked.
- **Writing Task 1, General Training** (`writing_general_t1`): Task Achievement covers the bullet points, purpose, and tone for the reader.
- **Writing Task 2** (`writing_t2`): Task Response.
- **Correct criteria per task:**
  - Task 1 uses TA, CC, LR, GRA; Task 2 uses TR, CC, LR, GRA.
  - Each task is assessed in its own model call; tasks are assessed independently.
- **Full Writing:**
  - one Task 1 plus one Task 2 are combined with Task 2 weighted ×2 (see Policies);
  - two Task 2 essays give no combined band.
- **Speaking Parts 1–3** (`speaking_p1..p3`):
  - FC, LR, GRA, PR judged across all the recordings given;
  - a single part is flagged as a less reliable estimate.
- **Pronunciation comes only from audio.**
  - With any part missing its recording, pronunciation is `null` and no Speaking band is produced. This holds even if the model returns a figure.
- **Versioning:** every result records the engine, mode (`manual`/`auto`), rubric `id@version`, prompt version, scoring policy version, model, calibration status and time.

## Policies
**Published facts** (ielts.org, "IELTS scoring in detail", read 15 Dec 2026):
- criteria are equally weighted, and a task's score is their average;
- Task 2 carries more weight than Task 1;
- an average ending .25 rounds up to the next half band, and one ending .75 up to the next whole band.

**Jamy policies** (`POLICY` in `scoring.ts`). Not published rules; confirm or change them in calibration:
- Task 2 : Task 1 = 2 : 1.
- Task and section averages round like the overall band.
- Criteria are marked in whole bands.
- Under-length writing is flagged for the teacher. There is no automatic penalty beyond the criterion bands.

## Workflows
- **Manual (live on this branch):** the teacher presses *Draft feedback with AI* in the review dialog.
  - The engine returns a draft: per-task bands, a combined band with its rule, criteria comments, verified corrections, warnings and the rubric/prompt/model line.
  - The teacher edits it and saves. Students see only what the teacher saves.
- **Automatic (engine ready, pipeline not built):** the same `assessWriting` / `assessSpeaking` with `mode: "auto"`. It needs:
  1. A migration with `assessments` (`center_id`, composite FKs to `submissions`, `rubric`, `prompt`, `engine`, `model`, `mode`, `result jsonb`, `created_at`).
     - RLS: the group's mentor, academic manager and owner read it. Students and parents never read it; teachers release results through the existing review.
     - Append-only, like payments, so re-assessments are new rows.
  2. A queue row on submit, for work with `open` or `speak` questions (trigger next to 0061). A worker drains it with the service role and its own limit row in `ai_requests`. A student's session cannot claim AI requests.
  3. A per-centre switch (off by default) and an AI budget. This ties into the owner's AI usage page and the P2 plan.
  - **Not started:** schema change, needs approval. Part of Sprint A1.

## Sprint A1: open items (do not close until all pass)
1. **Calibration study.** Not done; no results exist, and none may be claimed.
   - A Jamy-written script set: Academic Task 1 with visuals, General Training Task 1, Task 2, and Speaking recordings with consent.
   - Double-marked by at least two trained teachers.
   - Record exact agreement, agreement within half a band, and mean difference per criterion and per task, engine against teachers.
   - Only then may a rubric's `calibration` move to `pilot` or `calibrated`, in a new rubric version.
2. **Confirm or adjust the Jamy policies** above with the calibration data.
3. **Staging:**
   - the manual workflow against the live AI provider, with real recordings (m4a/webm) and a chart image;
   - check the AI limit rows and cost in `ai_requests`;
   - check the provenance line in the review dialog.
   - Needs a QA centre (`qa-*`) and the owner's UI check, as agents don't sign in to production.
4. **Automatic pipeline** (migration, queue, worker, per-centre switch). Needs approval.
5. **Authoring the task type:** a task-type selector on writing and speaking questions in the editors, so the engine stops guessing. Today the guess is labelled in the result.
