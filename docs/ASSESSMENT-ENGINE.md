# Automatic AI assessment engine (Sprint 1, Sprint A1)

_Branch `claude/stoic-curie-fiw0cm`, migration `0078_assessment_engine`. Not merged, not applied, not deployed._

When a student submits homework that has written (`open`) or spoken (`speak`) answers, the database queues an assessment job. A server worker marks those answers with IELTS-style bands, criteria and corrections. Postgres validates the result and computes the score. Then either a mentor approves or changes it (the default), or, if Jamy has allowed it for the centre, a clean result is released to the student automatically. Multiple-choice and other keyed questions are still marked by the answer key in Postgres, exactly as before.

## How it works

```
student submits ──► submissions.status = submitted
                      │ trigger app.enqueue_assessment (one live job per submission)
                      ▼
                 assessment_jobs (pending)
                      │  pg_cron every minute → app.assessment_dispatch_tick → pg_net POST
                      │  (+ an after() head start from the submit action; ASSESSMENT_HEAD_START=off disables it)
                      ▼
      /api/assessments/dispatch  (Bearer ASSESSMENT_DISPATCH_SECRET)
                      │  runAssessments: claim (≤ 6 items, budget reserved) → input →
                      │  per answer: AI → assessment_item_save → … → complete, or yield and continue
                      ▼
 submission_assessments (immutable version, flags, deterministic score)
                      │
      ┌───────────────┴────────────────┐
 mentor_approval (default)        auto_release (only if allowed by Jamy,
 mentor: approve / override        no flags, still unreviewed, not a mentor retry)
      └───────────────┬────────────────┘
                      ▼
 assessment_releases (append-only) → submissions reviewed → existing notice,
 parent Telegram message and coins (once), academic timeline (once)
```

### Queue reliability
- **Durable and asynchronous.** Jobs are rows, and pg_cron wakes the app every minute while work is due. Closing the browser changes nothing. The `after()` call on submit only saves up to a minute; nothing depends on it.
- **Leases.** `assessment_claim` gives a job a random lease token for 240 s. The worker renews it every 60 s. An expired lease is taken back by the next claim: pending again, or `failed` (`lease_expired`) once `max_attempts` is reached.
- **Fencing.** `assessment_input`, `assessment_renew`, `assessment_complete` and `assessment_fail` all require the current token. A stale worker's result is refused (`reason: stale`). Its AI usage is still recorded, because it was paid for.
- **Idempotency.**
  - A partial unique index allows one pending or processing job per submission.
  - `job_id` is unique on versions, so one result per attempt.
  - The first release is unique per submission, and `supersedes` is unique.
  - A double click on approve is a no-op.
  - A mentor acting on a stale view is told to reload.
  - Notifications, Telegram messages, coins and the timeline entry fire once (tested).
- **Retries.** A retryable error waits 1, 5, then 15 minutes, up to `max_attempts` (default 3). Missing AI keys or exhausted credit hold the job for an hour without using an attempt.
- **Bounded processing.** The dispatch route starts no new job after 50 s, and the function limit is 300 s. A job killed mid-way is recovered when its lease expires.
- **Large homework (any number of answers).** A claim takes at most 6 answers (fewer if the budget only covers fewer). Each marked answer is saved at once with `assessment_item_save` (fenced by the lease token, validated, usage recorded). When the batch or the job's time budget (150 s) runs out, `assessment_yield` puts the job back to pending **without using an attempt**, provided something was saved since it was claimed; a call that saved nothing counts as a failed attempt (`worker_timeout`), so a job can never loop for free. The next claim continues with the answers not yet saved. Each answer is sent to the AI once.
- **No partial finals.** `assessment_complete` builds the version only when every answered written or spoken question has a saved result; otherwise the attempt fails (`incomplete`, retried). An answer the AI cannot mark (no recording, recording over 15 MB, `unassessable`) is saved with a flag and no band; the version then has **no final score**, the mentor sees "The AI could not mark every answer… Give the score yourself", and "Approve" is hidden.
- **Answers changed.** If the answers' hash differs at completion, the job is cancelled (`answers_changed`).
- **Live student page.** While a submission waits, the student page polls a small server action (`homeworkStatus`) every 10 s (backing off to 60 s, only while the tab is visible, stopping after 30 minutes) and refreshes itself when the status changes. No realtime channel or extra RLS is needed.
- **Off switch.** When the centre switches assessment off, nothing is queued and queued work is cancelled at the next claim.

### Scoring (deterministic, in Postgres: `app.assessment_score`)
- A written or spoken question is worth its `marks` (1–100, default 10; set in the question editor). It earns band / 9 of those marks.
- **No weight, or only one kind of question:** final score = earned marks / total marks.
- **With a weight W** (assignment page: "Fixed share for auto-marked questions"): W% comes from the keyed part and (100 − W)% from the written and spoken part.
- The model's numbers are never trusted:
  - criteria must be the four named IELTS criteria;
  - bands must be halves from 0 to 9;
  - the item band must be the criteria mean rounded down to a half;
  - the overall band is recomputed from the item bands.
- IELTS bands are stored separately from the homework percentage: `band` on versions and releases, and `score` on submissions.

### Rubrics, task types and versions (Sprint A2, step 1)
Marking uses **Jamy-authored rubrics** in the prompt. This is prompt and rubric engineering with deterministic checks, not model fine-tuning. The official IELTS descriptors are not in the prompts, the app or the repo.
- **Rubrics** (`rubrics.ts`, set `1.1.0`): Academic Task 1, General Task 1, Task 2, writing practice (ordinary homework that is not an IELTS task) and Speaking Parts 1–3. Every criterion has an anchor for bands 0–9. All are `uncalibrated`.
- **Task type** (`tasks.ts`): the author picks it in the question editor. Without one the engine guesses from the wording, and the mentor sees "guessed". Older homework is always guessed; wording that doesn't look like an IELTS task is marked as writing practice.
  - Stored as `task` on the question (0080). Homework saved between step 1 and 0080 has it as a tag in `options`; `authoredTask` and `app.question_task` still read that. Nothing writes the tag any more.
- **Criteria** must be exactly the rubric's: Task Achievement for Task 1, Task Response otherwise.
- **Band 0 is a non-attempt.** It is kept only for writing with no English in it (all four criteria 0, flag `not_english`). Any other 0, or a mix of 0 and other bands, gives no result: `unassessable`, and the mentor marks it.
- **Nothing missing is filled in.** The model returns `null` for a criterion it cannot judge, and that answer gets no band. A spoken answer with no recording, an empty file or an empty transcript gets no band, so there is never a pronunciation score without audio.
- **Academic Task 1:** the model gets the passage text only, not pictures. With no passage the result is flagged, because the figures could not be checked.
- **Rounding** is one named policy, `jamy-scoring-1.0.0` (`policy.ts`): the criteria mean, rounded down to a half band. Postgres enforces the same rule, so changing it needs a migration too.
- **Version stamp** (`release.ts`): `submission_assessments.prompt_version` stores, for example, `assess-2026-12.2+r1.1.0:Gw`: prompt version, rubric set, and one letter per answered question (small letter = guessed). The table is immutable. Results made before this keep `assess-2026-12.1` and show "no rubric recorded".
- **Two kinds of release** (0102, `assessment_engines.scale`): `band` for IELTS, `level` for General English (`assess-2026-12.3`, `level-marker.ts`, criteria set 2.0.0, letters `E` and `S`). One of each can be current. New General English jobs go to the level release once it is current (it is not yet); IELTS jobs never do. Its set in `levels.ts` is immutable like the rubrics.
- **Published versions are never edited.** A change to a rubric, prompt, schema or policy needs a new version and a new line in `RELEASES`. `tests/ts/rubrics.test.mjs` pins a fingerprint of each.

### One engine, pinned releases (Sprint A2, step 2, migration 0080)
- **One path for marking.** A hand-in and a mentor's click both create a row in `assessment_jobs`. The old "Draft with AI" / "Speaking feedback with AI" buttons, their prompts and their `feedback` / `speaking` request kinds are gone; `claim_ai_request` refuses those kinds. Old `ai_requests` rows stay.
- **Making assignments is separate.** Generate, extract and audio keep using `claim_ai_request('generate' | 'extract' | 'audio')` and never touch the queue (`tests/ts/assessment.test.mjs` checks this).
- **`request_assessment(submission, seen)`** is the mentor's request:
  - `running`: a job is already waiting or running. `ready`: a newer result than the one on the mentor's screen exists. Neither starts or charges anything.
  - `queued`: a new job. If the last one failed or was cancelled with the same answers and release, the answers it had marked move over and are not paid for again.
  - The row lock on the submission and the one-live-job index make racing clicks one job. The 5-request limit, permissions and the centre's switch are unchanged.
- **Pinning.** `assessment_jobs.engine_version` is set by a trigger when the job is created and can't be changed. It names a row of `assessment_engines` (prompt version, rubric set, scoring policy), whose rows are never edited.
  - The worker sends the releases it has (`engines.ts`); the queue gives it only those jobs. Every batch and retry uses the job's release.
  - `assessment_complete` refuses a result stamped with another release (`version_mismatch`: the job fails and the mentor is told).
- **Publishing a new release:** keep the old prompt in the app, add the new one to `engines.ts` and `release.ts`, deploy, then insert the row and move `is_current` in a migration. Remove an old release from the app only when no live job is pinned to it.
- **Deploy 0080 before the app.** Between the two, jobs wait in the queue: the old app claims nothing after 0080, and the new app claims nothing before it. Hand-ins are never blocked. Work already in the queue is pinned to the current release and marked again from the start.
- **The staff page** follows running checks by itself (the same polling as the student page) and has a message for each state: waiting, running, trying again, on hold (with the reason), ready, no score, failed, cancelled. When a second opinion fails, it says the result shown is the earlier one. What the mentor has typed is never replaced.

### One engine in parts (26 December 2026, no change to results)
A release is made of separate providers behind their own interfaces (`src/lib/assessment/providers.ts`); the queue, the limits, the ledger and the mentor's review are the same for all.

| Interface | Marks or makes | In release `assess-2026-12.2` | Candidates (cannot mark students' work) |
|---|---|---|---|
| `WritingAssessor` | writing tests | Gemini 3.7 Flash | GPT-6.1 Sol, GPT-6.1 Terra, Claude Sonnet 5.6, Mistral Large 4 |
| `HomeworkMarker` | written homework | the same | the same four |
| `SpeakingAssessor` | every spoken answer | the same; **switched off**, see below | Azure Speech, Voxtral or MiMo for the sound, plus one of the four for the language |
| `HomeworkGenerator` | drafts (`AI_GENERATION_MODEL`) | Mistral Large 4 | any registered model |
| `FileExtractor` | uploads (`AI_EXTRACTION_MODEL`) | GPT-6.1 Terra | any registered model that takes files |

- **Old results keep their engine.** Jobs stay pinned to the release they were created with (0080). The worker runs only `ENGINES`. A candidate is not in that list, the database does not know its name, and no file of the app imports it (tested).
- **No silent change.** If a release's model has no strict host, its jobs wait. No other model takes over. Today that is so for `assess-2026-12.2`: **AI marks nothing until a calibrated release exists, and mentors mark.**
- **Speaking in two steps.** Something that hears the original recording gives the transcript, the facts about delivery and, if it is a model that can, a pronunciation band. A text model then judges the other three criteria and is never told or asked about pronunciation. If it marks it anyway, the answer is thrown away. Azure's scores measure closeness to a reference accent: they are kept as evidence and never become a band. So with Azure alone there is no complete result, and the mentor gives the pronunciation band.
- **A new release:** pass the gate in `docs/CALIBRATION.md`; add the winner to `release.ts` and `engines.ts` under a new name; deploy; make it current in the database.

### Speaking is marked by mentors for now (migration 0091)
`app.ai_total.speaking_on` is **false**. While it is, no job is queued for work with a spoken answer, waiting ones are cancelled, a retry is refused and no paid call can be registered, whatever app is running. The mentor listens to the recordings, may give a band for each criterion, and Jamy works out the band and the score as it does for its own results (`src/lib/assessment/by-hand.ts`). A Jamy admin switches it on at `/platform/ai` with a reason, after calibration and after recordings can be converted.

### Flags that always send work to a mentor
The flags come from three places: model output (`off_topic`, `not_english`, `unassessable`), server checks (`suspected_injection`, `too_short`, `outlier`, `inconsistent`, `unverified_quotes`, `no_audio`, `audio_too_long`) and the database (an answer saved without a result keeps its own flag, and the final score stays empty). A flagged result is never auto-released, and neither is a result from a mentor's "Ask AI again". The model's self-reported confidence is not used at all.

### Prompt injection
- The student's text, the question and the passage are each fenced in tags with a random nonce per request. Look-alike tags, hidden characters and the nonce are removed from the text.
- The system prompt says the fenced text is never an instruction.
- A heuristic (`src/lib/assessment/prompt.ts`) flags attempts to steer the marker. A flagged result waits for a mentor.

## Service-role use (least privilege)
The worker uses the service-role key **only on the server**: `src/lib/assessment/worker.ts`, reached from `/api/assessments/dispatch` (shared secret) and from the submit and retry actions through `after()`. It touches:

| What | Why |
|---|---|
| `assessment_claim`, `assessment_renew` | take and keep jobs (limits, budget and retries are decided in SQL) |
| `assessment_input` | the leased job's written answers and recording paths, never answer keys (tested) |
| `assessment_complete`, `assessment_fail` | hand in a result or failure, fenced by the lease token; SQL validates, scores and releases |
| `speaking_audio_due`, `speaking_audio_purged` | recording retention |
| Storage `speaking-answers` | download a recording at a path the database checked belongs to the student and homework; delete recordings past retention |
| `finish_ai_usage` (`src/lib/ai/usage.ts`) | record tokens and cost of every AI call, server-side |

All of these functions are granted to `service_role` only (`revoke … from public, anon, authenticated`). The key is never sent to a browser (`server-only`).

**The cost-accounting hole is closed.** Before 0078, any staff user could call `finish_ai_request` with any cost. It is now revoked from `authenticated`. Usage is written by the server through `finish_ai_usage`. An unknown cost is stored as `NULL` with `cost_status = 'unknown'`, never as 0.

## Plans, limits and budget reservation
- **No universal default.** `ai_plans` (Jamy admins, `/platform/ai`) holds named plans: assessments a day, a month, and a monthly budget in USD or "no budget cap". No plans are created by the migration: Jamy chooses the tiers together with the subscription work.
- A centre's limits are its `center_ai_limits` overrides, then its plan (`plan_code`), then the platform's default plan (`ai_limit_defaults.default_plan_code`). **A centre with no plan and no default plan gets no AI marking** (`no_plan` hold, rechecked hourly); Settings say "None yet… Ask Jamy to choose a plan."
- `ai_limit_defaults` keeps the default plan, the per-answer reserve for unpriced models ($0.05), attempts (3), retention (audio: kept, `null`, never deleted automatically; AI texts: 730 days) and the minutes-saved estimate.
- Limits are counted from a job's first claim (a retry is not a new assessment), in the centre's time zone. A held job waits with `hold_reason`: `no_plan`, `limit_day`, `limit_month`, `budget`, `budget_reserved`, `price_unknown`.
- **Budget reservation.** A claim runs under a per-centre advisory lock and reserves an estimate for the answers it takes: a generous token count at the model's price (writing 4k in / 3k out; speaking 14.6k in, of which 9.6k audio, / 4.5k out, since 0083), or the per-answer reserve when there is no price. It checks *spent this month + other running jobs' reservations + this reservation* against the budget, shrinks the batch to what fits, and holds the job (`budget_reserved`, 15 min) when nothing fits while others are running, or (`budget`, until the month ends) when the budget is used up. The reservation shrinks as each answer is saved and is cleared by a trigger whenever the job leaves `processing`. Concurrent hand-ins therefore cannot overspend by more than the gap between an estimate and a real call (tested with racing claims: `22_assessment_engine.sh` 76f).
- **Unknown prices are explicit.** With a budget set, a model whose price isn't in `ai_model_prices` and whose provider doesn't report cost is held (`price_unknown`) rather than spending blind. OpenRouter reports cost per call.
- Tokens tracked per call: input, output, reasoning and audio. Owners see spend and the amount reserved in Settings; Jamy admins see each centre's plan, effective limits, spend and reservation.

### One gate for every paid AI call (migration 0081)
A plan now covers **all** paid AI of a centre, not only marking. It has a list of features (`assessment`, `generate`, `extract`, `audio`, `test`), a centre can have its own list and an end date (`valid_until`), and there is one monthly budget for everything. Existing plans keep `assessment` only: Jamy adds the others in `/platform/ai`.

| Paid call | Gate in the database |
|---|---|
| Assignment draft, question extraction, homework audio (`homework/new/actions.ts`) | `claim_ai_once` (0090), then `claim_ai_request`: role, plan, feature, 20 an hour, 200 a day, budget |
| Written and spoken marking (worker) | `assessment_claim`: plan, feature, plan limits, budget |
| Jamy's own tests, library audio, podcasts, studio recordings (`/platform`) | `claim_ai_once` (0090), then `claim_admin_ai_request`: Jamy admins only, 120 an hour, Jamy's own monthly budget (0082; no centre pays) |
| Studio worker for a centre | refused in the app; `enqueue_audio_job` also checks the plan |

- **Reserve, call, settle.** The claim runs under the same per-centre lock as marking and stores `reserved_usd`: the most the request can cost (its token limits, or the bytes of the script) at the model's price. An unpriced model is refused under a budget unless the provider reports its cost. `finish_ai_usage` then replaces the reservation with the real cost.
- **What a failed call costs** is recorded as it was: refused by the provider = 0; answered but unusable = the real cost; timeout, lost connection, broken-off answer, an answer without a cost, or any 5xx except 503 = **unknown**, and the reservation stays counted until the month ends. Turns of a recording that were spoken are counted even if the recording fails or cannot be saved. A request whose server died is held for 15 minutes, then counted at its reservation.
- **No blind repeats.** Within one request only 429 and 503 answers are tried again (once). A call that may already have been billed is not.
- **Who can change it.** Plans, features, end dates, prices and defaults: Jamy admins only (`save_ai_plan`, `save_center_ai_plan`). An owner cannot write these tables or call the functions (tested). `ai_access` tells a page what to show; it is not the gate.
- **Without a plan** everything that is not AI still works: "Write it yourself" (`/homework/new/write`), the Jamy Library, assigning, marking by hand.
- `tests/ts/ai-cost.test.mjs` fails when a new file starts calling a paid provider, until it is reviewed.

### The scheduler's failed call (staging, 2026-12-23 19:17 UTC)
One `pg_net` request to the dispatch route failed with `Error in the HTTP2 framing layer`. That is the connection between Supabase and Vercel breaking, not an answer from the app. The next minute's request worked. The cause was not found; it happened once.

`pg_net` does not repeat a request. pg_cron sends a new one every minute while work is due, so a lost request costs about a minute. If the request arrived and only the *answer* was lost, the work goes on and the next request is harmless:
- a job that is running is not claimable, and claims skip locked rows, so the second request finds nothing (tested);
- one live job per submission, one result per job, and each answer is saved once under the lease token;
- a worker that lost its lease cannot save, complete or release (`stale`).

**What remains:** if a worker dies in the middle of a call, that one question may be billed by the provider and asked again, once (0082).

### Every marking call is registered before it is sent (migration 0082)
- `assessment_call_start` checks the lease, the question and the budget for this call's real size, and writes its `ai_requests` row. No row, no call: if the database does not answer, nothing is sent.
- The answer's cost fills that row. A crash leaves it `unknown` at its reservation; if the worker was only slow, the real cost replaces it, once.
- Two lost calls for one question end the job (`calls_lost`), and the mentor marks it or asks again. Unusable answers and busy providers still follow the 3 attempts.
- A call larger than what the budget has left puts the job on hold. It uses no attempt, and answers already marked are kept.
- **Reservations are ceilings.** `app.ai_reservation` counts $0.05 for each 7,500 tokens in or 5,000 out. `MAX_PRICE` in `src/lib/ai/gemini.ts` is the price OpenRouter may not pass; a test checks that the two agree. Change them together.
- `src/lib/ai/bill.ts` reads OpenRouter's monthly figure; `app.ai_cost_watch` compares and writes `ai_alerts`.

To look for it: `select created, error_msg from net._http_response where error_msg is not null order by created desc` (kept about 6 hours).

### The overall limit (migration 0090)
One limit over every paid AI call in the database: all centres, features, providers, second attempts and marking. It starts at **$30 in all and does not reset**, not on 1 January either; a Jamy admin sets it on `/platform/ai`, in all or for each month.

- **Where.** A trigger on `ai_requests`, because every paid call is a row there before it is sent. Requests ask one at a time under one lock, so together they cannot pass it (tested with racing requests).
- **What counts.** The real cost; without one, the reservation; rows from before reservations, $0.05. Everything spent before 0090 counts. Rows deleted with their centre stay counted (`app.ai_other_spend`).
- **What does not.** Jamy's own library work (no centre; kinds `test` and `audio`), which has its own monthly budget. **It is switched off** until a Jamy admin switches it on on `/platform/ai` (`app.ai_total.library_on`); the database refuses it, whatever the app or its keys.
- **Calibration** (`scripts/assessment-calibration.mjs`) registers every call here first (`claim_calibration_ai`, kind `calibration`, no centre). Refused, no database, no 0090, or production's address: nothing is sent.
- **Spending the database cannot see**, somebody using a key by hand: enter it with "Add spending". The limits on the keys are the wall against it.
- **At the limit** drafting is refused with the reason, and marking waits (`ai_total`) without using an attempt; raising the limit wakes it. Alerts at 80% and 95%.
- **It is per database.** Staging and production each have their own. **On production, set the real limit before opening to centres**, or AI stops at $30.
- It is a second wall, not the only one: keep a limit on every key at the provider.

### The same request twice (migration 0090)
Drafts, uploads, tests and recordings go through `claim_ai_once` (`src/lib/ai/once.ts`). The server makes a fingerprint of everything that decides the answer (a file by its bytes); the browser sends an attempt id for each press of the button.

- The same person asking for the same thing while it is being made is refused, whatever the attempt.
- After it finished they get the stored answer, free, for a day: also after a reload, in another tab, or when the answer was lost on the way. The page says so.
- **Another one is made only when asked for by name:** "Make a new one" on a draft, "Record again" on a recording. That request is protected in the same way.
- Two things can still be paid twice, and both stay inside the limit: a call that timed out may have been charged by the provider, and the person tries again; and a recording whose file was replaced is made again.
- A failure stores nothing. A request whose server died stops blocking after 15 minutes.
- The Jamy library has the first rule only. Marking has its own: one live job per hand-in, and saved answers are not marked again.

**The app needs 0090.** Without it drafting and recording are refused, never sent unprotected. Apply 0090 after 0089 and before this app.

### Unknown costs, read later (migration 0090)
A call of unknown cost keeps OpenRouter's id of the answer when there was one. Once a day, with the bill, `bill.ts` asks OpenRouter what it charged and replaces the reservation. What cannot be read back stays counted at its reservation: timeouts (no id), and Fish Audio (no such request; compare its usage page by hand).

### Audio: what the reservation assumes (migration 0083)
OpenRouter's `max_price` has a price for prompt and completion tokens. Its documentation does not say how it treats audio input, so a spoken answer's audio is reserved on its own:

- **Length.** Measured by the server from the file's own audio packets before anything is sent (`src/lib/assessment/duration.ts`): Opus in WebM, Ogg or MP4, and AAC in MP4, which is all the recorder makes. File size, file name and header times are not trusted. Over 305 seconds: not sent, flag `audio_too_long`. A length that cannot be read: not sent, flag `unassessable`; the mentor marks it.
- **Tokens.** 32 tokens a second (the figure Google gives for Gemini). The call is registered with the real length; until then `assessment_claim` holds what the question allows (`max_seconds` and 5 more; 120 seconds if it has none), since 0090. Before, it always held 300 seconds.
- **Price.** $7 per million audio tokens (`AUDIO_PRICE` in `gemini.ts`, the same number in `app.ai_reservation`), or the price list's audio price when that is higher.
- **Result.** the $0.05 block for the text plus $0.000224 a second: $0.0612 for a 45-second question, $0.0780 for two minutes, at most $0.1172 for five. The call is registered with the measured length, and what it really cost replaces that. A batch of 6 answers of 45 seconds holds $0.37 (before 0090: $0.70).

Before 0083 audio was counted as text: a long answer held $0.10 in all, enough only while audio cost less than about $6 per million. For a provider that does not report cost, audio was also priced as text; now it has the audio price.

**These are assumptions. Nothing here was checked against the real provider or a real bill.** The reservation is not a ceiling when:
- the model bills audio above $7 per million and the price list does not say so. Check the audio price before changing the model;
- the model counts more than 32 tokens a second.

## Speaking and writing tests (migration 0083)
A test is an ordinary assignment with `content.exam` = `speaking` or `writing`. It is created at `/homework/new/exam` (by hand, or from an AI draft claimed as `generate`), approved, set for a group and marked through the same paths as other homework. The rubrics, prompts and engine release did not change.

- **Shape** (`app.check_exam`): speaking is Part 1 questions, one Part 2 card, then Part 3 questions, 14 at most, 2 minutes an answer at most. Writing is Task 1 then Task 2, worth 10 and 20 marks.
- **Taking it** (`/exam/homework/[id]`): `start_exam` stores `submissions.deadline_at` (writing 60 minutes, speaking 45) and returns the questions, which are not readable before that. `save_exam` refuses anything after the deadline and hands in what was saved; `app.close_expired_exams` (pg_cron, each minute) does the same for a closed browser. A spoken answer is final: the database refuses a second one, and Storage refuses a new recording for it.
- **The examiner's voice** is the browser's own speech, with an English voice, or the text when the device has none. No paid voice.
- **Task 1 figures** (`question.data`): the student sees a table or a chart; the assessor gets the same numbers as the task material. Maps, processes and pictures are not supported.
- **Whole-test estimate** (`app.exam_estimate`, stored in `submission_assessments.exam`). Two Jamy conventions, not published IELTS rules:
  - `jamy-speaking-test-1.1.0` (0111; 1.0.0 before it): each criterion averaged over all answers, then the mean of the four, rounded down to a half band, once, at the end. The percentage comes from the same sum; in 1.0.0 each answer was rounded down to a band first. Homework with all three parts counts the same way since 0111. Every answer weighs the same, so a short Part 1 answer counts as much as the Part 2 talk.
  - `jamy-writing-test-1.0.0`: (Task 1 + 2 x Task 2) / 3, rounded down to a half band.
- **Nothing missing is filled in.** One answer without its band and four criteria (no recording, pronunciation not judged, Task 2 not written) means no band, no score, the flag `incomplete`, and a mentor decides. It is never released automatically.
- The estimate carries the same note as every AI band: uncalibrated, not an official IELTS score. Students and parents see it only after release (`my_homework_result`, `child_exam_results`).

## History, release and KPIs
- `submission_assessments` are immutable versions: AI versions, and mentor versions for overrides and manual marks. `assessment_releases` is append-only; each new release `supersedes` the previous one. The submission's `reviewed_at` changes on each release, while the release records keep the history.
- **Approved or override (0081, 0111).** The form shows the AI score exactly (80.29). A release is `approved` when the score and band are the AI's, also when only the note to the student changed (the note is then stored in a mentor version; the AI version is never edited). It is an `override` only when the score or band changed. Releases before 0081 keep their label, so some old `override` rows are rounding only.
- **The mentor's approval (0111).** `correct_assessment` takes the mentor's marks beside the AI result on their screen.
  - A criterion is the mentor's number or `{"ai": true}`: left exactly as the AI gave it, also when that is 6.17. The database fills it in, counts the band and the score, and decides what changed. The browser shows a preview from the same whole numbers.
  - Nothing changed: `approved`, with the AI's band and score to the last digit. The band, the score or one criterion changed: `override`, also when the percentage is the same.
  - Every criterion of every answer has to be there. Half a form is refused, in the form, in the action and in the database.
  - A band or score of the mentor's own, without criteria: the student and the parent see it alone, not beside the AI's criteria and estimate. This also holds for results from before 0111, when they are read; nothing stored changes.
  - `submission_assessments.scoring_policy` says how a result was counted: `jamy-result-1.1.0`, or null for before 0111. `jamy-scoring-1.0.0` (one answer's criteria to its band), the writing policies and `jamy-level-1.0.0` did not change.
  - The comparison with mentors (`app.ai_pairs`) uses real corrections only. Old rows where every mark is the AI's, rounded to the half, are left out: the form made them.
- `review_submission` keeps its signature; it records a `manual` release, or an `override` when an AI version exists. Marks by criterion beside an AI result go through `correct_assessment`, also from the older app.
- **KPIs.** `mentor_kpis` excludes `reviewed_via = 'auto'`, so automatic releases don't inflate mentors' reviews (tested). A mentor's approval or override still counts as their review.
- `assessment_stats` gives the separate counts: AI-assessed, flagged, failed, released automatically, approved, overridden, manual, overrides after release, processing time (average and p90), and estimated minutes saved. Admins also see tokens and known or unknown cost.

## Retention and access
- **Who sees what.** Students and parents see nothing until release, then only the released version, through `my_homework_result`. Mentors see their groups' jobs, versions and releases. Owners, admins and academic managers see their centre's. Other centres see nothing (tested). The `aal_required` (MFA) policy applies to every new table.
- **AI texts.** Comments, corrections, transcripts and AI feedback are redacted after `text_retention_days` by a daily cron. Bands, scores and who did what are kept. Released feedback stays, as the teacher's mark.
- **Recordings.** Recordings past `audio_retention_days` after marking are deleted through the Storage API by the daily `retention` task, then recorded in `speaking_audio_purges`.
- **Audit log.** Assessment versions are deliberately not copied to `audit_log`, which keeps rows forever, so student text would never expire. Releases, limit changes, settings and prices are audited.

## Assessment quality: not yet verified
The unit tests, the SQL suite, the DB end-to-end test and the signed-in E2E use a **fake AI**. They prove the plumbing, not the bands. The calibration protocol, dataset format, adversarial probes, gate and runner are in `docs/CALIBRATION.md`; it needs real anonymised answers and two mentors' blind marks, which have been requested from the founder. No centre gets `auto_release_allowed` before that gate passes. Repeat after any model or prompt change (`PROMPT_VERSION`).

## Beta (migration 0103)
Two releases, `assess-2027-01.1` (IELTS bands) and `assess-2027-01.2` (marks for a CEFR level), both off. Published releases are never changed; the older ones point to a model without a strict host and can mark nothing.

- **The picture.** A Writing Task 1 goes to the AI with its picture or its figure's numbers. The model first says what it reads. If the picture is missing, too small, inside a PDF or DOCX, or the reading fails, there is no mark for that task: the flag `visual_missing` or `visual_unreadable` sends it to the mentor. The database refuses a mark without a read picture.
- **Who may use it.** Only a centre listed in `ai_beta_centers`, for the kinds of work written there (`ielts_writing`, `ielts_speaking`, `level_writing`, `level_speaking`), with the date and words of its privacy agreement. The release can be switched on only after a quality check (`ai_quality_checks`) passed with the real provider and a Jamy admin accepted it. Every switch asks for a reason and is in the audit log. Page: `/platform/ai`.
- **A mentor releases every result.** The database refuses the automatic release of a beta result.
- **For calibration.** `submission_assessments` keeps the AI's marks unchanged; the mentor's band, criteria and words are stored apart. `/platform/ai` shows how far they lie from each other. That is a comparison with mentors who saw the AI's marks first, so it is kinder than a blind one. The gate stays `docs/CALIBRATION.md`.
- **The check before launch:** `scripts/ai-prelaunch.mjs`. It proves that the provider, the pictures and the defences work. It does not measure accuracy.

## Estimated AI cost
The formula is per call, as `app.ai_cost` computes it: tokens × the price per million. Rough sizes per call:
- **Essay** (250–350 words): about 2–3k input tokens, and up to about 2k output tokens (reasoning capped at 1,024).
- **Spoken answer** (2 minutes): about 4k audio tokens (about 32 tokens a second on Gemini) plus 1k text, and up to about 2.5k output tokens.

Worked example. The prices are **illustrative, not confirmed**: they are a Gemini Flash-class list price ($0.30/M text in, $1.00/M audio in, $2.50/M out). Enter the real current price in `/platform/ai` before trusting any figure.

| | per answer | 200 a day for a month |
|---|---|---|
| Essay | about $0.003–0.006 | about $18–36 |
| 2-minute spoken answer | about $0.008–0.011 | about $48–66 |

A retry repeats the cost only for answers not yet saved, up to 3 attempts. Once the plan's budget is used or reserved, the centre's jobs wait, and owners see this in Settings.

## Deploying (needs the founder's approval at each step)
The full plan, prerequisites, staging steps, recovery drills, monitoring and founder actions are in **`docs/ASSESSMENT-STAGING.md`**. In short: **production has no `pg_net`** (as of 2026-11-25), and without it and the two Vault secrets the dispatcher does nothing (`'no pg_net'` or `'not configured'`). On a protected staging deployment two optional Vault entries add Vercel's protection-bypass header for that one host (`'bypass not usable'` if they don't fit; never on production). Only the non-durable `after()` head start would run. 0078 switches **all existing centres off**; new centres start on, in mentor approval, but nothing is marked until a plan is assigned. The signed-in local run is described in `docs/ASSESSMENT-E2E.md`.

### Verification (no staging: throwaway QA centre, as `docs/SECURITY.md` requires)
- Create centre `qa-assess-*` and users `qa.*@linguabc.test`.
- **As the student:** submit an essay. Check that a job appears (`select status from assessment_jobs …` as the mentor), and that within about 2 minutes a version exists and the student still sees "Being checked".
- **As the mentor:** approve. The student sees the score, band and corrections; one notification; coins once.
- **Override after release:** the student sees the new mark; no second notification.
- **Stale view:** override from two sessions at once, and the second is told to reload.
- **Daily limit:** set the centre's daily limit to 0 in `/platform/ai` and submit again. The job is held (`limit_day`), and the Settings page shows "Waiting for a limit".
- **No cost hole:** `select finish_ai_request(…)` as a mentor is refused.
- **Clean up:** delete the QA centre (procedure in `docs/SECURITY.md`) and fingerprint the other centres before and after.

### Rollback
`supabase/rollback/0078_assessment_engine.down.sql`:
- restores `review_submission`, `my_homework_result`, `claim_ai_request`, `mentor_kpis` and the `finish_ai_request` grant exactly (tested: the pg_dump diff against a clean 0077 database is empty);
- drops the new tables, unschedules the cron jobs, and deletes `assessment`-kind `ai_requests` rows. **AI assessment history is lost**; export it first if it is needed.

Submissions keep their scores and feedback. Revert the app to the previous deploy before or with the rollback, because the new pages read the new tables.

## Files
- **Database:** `supabase/migrations/0078_assessment_engine.sql`, `supabase/rollback/0078_assessment_engine.down.sql`.
- **Engine:** `src/lib/assessment/` (`rubrics.ts`, `tasks.ts`, `policy.ts`, `release.ts`, `prompt.ts`, `validate.ts`, `score.ts`, `engine.ts`, `worker.ts`, `view.ts`), `src/lib/ai/usage.ts`, `src/app/api/assessments/dispatch/route.ts`.
- **Screens:**
  - `src/app/(staff)/homework/[id]/` (review dialog, `assessment-actions.ts`)
  - `src/components/assessment/homework-result.tsx` (student)
  - `src/app/(staff)/settings/ai-*.ts*`
  - `src/app/(staff)/platform/ai/`
  - `src/app/(staff)/homework/assignments/[id]/weight*`
- **Tests:**
  - `supabase/tests/10_access_and_flows.sql` §76
  - `supabase/tests/22_assessment_engine.sh` (concurrency and rollback)
  - `tests/ts/assessment.test.mjs`, `tests/ts/rubrics.test.mjs`
  - `tests/ts/assessment.db.e2e.mjs`
  - `scripts/assessment-calibration.mjs`
- **Screenshots:** `docs/sprint1-screens/`. These are the real components rendered with synthetic data in a local harness, not the signed-in app. `6-student.png` was taken before the fix that stops the same feedback showing twice.
