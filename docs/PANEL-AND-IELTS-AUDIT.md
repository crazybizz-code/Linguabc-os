# Role panels and IELTS-based assessment: audit and plan

_2026-12-15. Findings and a plan for the founder to approve. **No panel, permission, prompt or schema has been changed.** Production was not touched._

---

## 1. Panel architecture audit

### How access works today
| Layer | Where | What it does |
|---|---|---|
| Routes | `src/app/(staff)/…`, `src/app/(portal)/student/…`, `src/app/(portal)/parent/…`, `src/app/(staff)/admin/…` (Jamy) | One staff shell for owner, admin, academic manager and mentor. Students and parents have their own portals. |
| Workspace | `src/lib/auth/current.ts` `getStaffContext` | Takes the user's **first** staff membership, in order owner > admin > academic_manager > mentor. `isAdmin` = owner/admin; `isStaff` = owner/admin/academic_manager. |
| Navigation | `src/components/workspace/sidebar.tsx` `NAV` | A menu per role. It only hides links. |
| Page guards | each `page.tsx` | Some pages redirect; many have no role check (list below). |
| Database | `app.is_staff` (`0002_access_control.sql:39`) = owner, admin, academic_manager; `app.is_admin` = owner, admin; plus `is_mentor_of_group`, `can_see_student` | The real authority. RLS and `security definer` RPCs. |

The **student and parent portals are correctly separated**:
- In `src/app/(portal)/actions.ts`, every student action uses `getPortalContext("student")`. The parent's only write is `setParentLocale`.
- `save_submission` checks the student's own enrolment (`0003_server_functions.sql:419–427`).
- The parent portal is read-only, apart from profile and payments.

### Findings: features in the wrong place
| # | Finding | Evidence | Effect |
|---|---|---|---|
| **R1** | **The mentor's "Today" page is the owner's centre overview.** | `sidebar.tsx`: `I.today` → `/dashboard`. `dashboard/page.tsx` has one `OverviewPage` for all staff roles: "Centre overview" heading, branch performance, centre-wide "Average band" and "Mocks completed". | Mentors see a business dashboard instead of their teaching day. RLS cuts the numbers down to their groups, but they are still labelled as centre-wide, so they mislead. |
| **R2** | **Owner and admin hold every academic *write* power in the database.** | `app.is_staff` includes owner and admin. It is used in `approve_assignment` (`0003:382`), `can_review_submission` (`0078:481`, review, override, approve the AI mark), `can_run_mock` (`0019:237`), attendance (`0003:347`), and about 80 other places. | An owner or admin can create, approve and assign homework, mark and override AI results, run mocks and mark attendance. Only the menu hides this; the database allows it. |
| **R3** | **Academic pages have no role guard.** | No role check in: `homework/page.tsx`, `homework/[id]/page.tsx` (renders `ReviewDialog` for every row, line 85), `homework/library/*`, `homework/new/upload`, `homework/new/ai`, `mocks/tests/[id]`, `attendance/*`, `schedule`, `progress`. | An owner who opens a homework URL gets the mentor's review and override form, and it works because of R2. |
| **R4** | **The admin approves mentors' academic content.** | `approve_assignment` checks `is_staff`. In the signed-in E2E, the admin approved the mentor's worksheet. | Academic quality control sits with an operations role. |
| **R5** | **There is no way to switch roles, so owners who teach use owner powers.** | `memberships_one_role_per_user` (`0001:101`) allows one membership per role per centre, so a person *can* be owner and mentor. But `getStaffContext` always opens the most privileged one, and the UI has no switcher. | In small centres where the owner also teaches, academic powers have to live on the owner. This is the likely reason for R2. |
| **R6** | **Jamy platform admin lives inside a centre's staff shell.** | `admin/*` is under `(staff)`. `getPlatformContext` → `getStaffContext` requires a centre staff membership. The `PLATFORM` section is appended to the centre sidebar. | The server checks are correct (`am_platform_admin`, 404 otherwise). But a Jamy admin must belong to some centre to use platform tools, and platform pages show that centre's header. |
| **R7** | **The owner has no academic overview or AI/budget/subscription area.** | Owner menu: Centre, Operations, Performance (`progress`, `coins`, `reports`, `mentors`, `staff`). AI spend, the plan and the reserved amount live in `/settings` (shared with admin). `/analytics` (academic analytics) is allowed for owners (`isStaff`) but only appears in the academic manager's menu. | The owner's two required areas are missing as such. |
| **R8** | **Duplicate menu entries for the owner.** | Owner menu has both `I.mentors` (`/mentors`) and `I.staffMentors` (`/staff`, "Staff & mentors"). | Confusing. |
| **R9** | **The academic manager role is not in the founder's role model.** | `member_role` has `academic_manager`, with its own menu (`NAV.academic_manager`). | Decision needed (see 2.1). |
| **R10** | **Two separate AI marking pipelines with different prompts.** | Mentor "Draft feedback with AI": `src/lib/ai/writing-feedback.ts`, `speaking-feedback.ts`. Automatic engine: `src/lib/assessment/prompt.ts`. | The same essay can get different bands from the two paths. Belongs to Task 2 (see 3.2). |

Correctly placed:
- AI assessment *settings* are owner/admin (`set_assessment_settings` → `is_admin`, `0078:1137`), which fits "Owner: AI usage, budgets".
- Finance, payroll and payments are owner/admin, both in the database and on the pages.
- Leads, parents, imports and debtors are admin pages.

## 2. Role separation: correction plan

### 2.1 Decisions needed first
1. **Academic manager:** recommended to keep it as the academic lead: approves mentors' assignments, sees all groups' academic work, handles escalations. If you'd rather drop it, its powers go to a "head mentor" flag on mentor memberships.
2. **Owners who teach:** recommended to give them a second membership as mentor and add a **workspace switcher** (R5), rather than keeping academic writes on the owner role.
3. **Admin and academic data:** recommended read-only access to academic *status* (who submitted, who is behind) for operations work, but no marking, approval or overriding.

### 2.2 Phases (each a separate PR; nothing applied without your approval)
| Phase | Change | Files | Risk |
|---|---|---|---|
| **P1: UI, no schema** | Mentor "Today" page: today's lessons, submissions to review, AI results waiting, mocks to examine (R1) | `dashboard/page.tsx` split into `owner-overview`, `admin-today` and `mentor-today` components | Low |
| | Owner menu: "Academic overview" (read-only: assessment stats, band trends, review backlog per mentor, mock results) and "AI & plan" (spend, reserved, plan, limits; subscription later) (R7). Remove the duplicate entry (R8). | `sidebar.tsx`, new `academic/page.tsx`, `ai/page.tsx` (reuses `assessment_stats`, `assessment_settings`) | Low |
| | Page guards: a shared `requireCapability("teach" \| "approve" \| …)` helper. Owner and admin are sent from the academic write pages to the read-only overview (R3) | `src/lib/auth/capabilities.ts`, academic `page.tsx` files | Low; UI only, the database still allows it |
| | Workspace switcher in the header, when a person has several roles in a centre (R5) | `current.ts` (selected membership in a cookie, re-checked on the server), `layout.tsx` | Medium |
| **P2: database** | Split `app.is_staff` for academic writes into `app.can_teach(center)` (mentor of the group, or academic manager) and `app.can_approve_academic(center)` (academic manager). Owner and admin keep `select`, not writes, on academic tables (R2, R4). | New migration replacing `approve_assignment`, `can_review_submission`, `can_run_mock`, attendance and homework RPCs; test section in `10_access_and_flows.sql` | **High:** it changes what existing owners and admins can do. It needs P1's switcher first, and a check of production for owners who currently mark work. |
| **P3: platform** | Move Jamy admin to its own route group `(platform)` with its own layout and guard, no centre membership needed (R6) | `src/app/(platform)/…`, `platform.ts` | Medium (routes move) |

Before P2 goes to production, a read-only SQL count of how many owners and admins have reviewed or approved academic work (`assessment_releases.released_by`, `assignments.approved_by`) shows who would be affected.

---

## 3. IELTS references: sources, versions and permissions

### 3.1 What was obtained (2026-12-15)
| Source (as given) | Result |
|---|---|
| `ielts.org/cdn/Guides/ielts-writing-band-descriptors.pdf` | **404** |
| `cdn.ielts.org/ielts-guides/ielts-speaking-band-descriptors.pdf` | **404** |
| The same descriptors and "key assessment criteria" PDFs linked from the official scoring page (`ielts.org/cdn/ielts-guides/…`) | **404**. The site's newer assets come from `cdn.craft.cloud`, which this environment does not allow. **The band descriptors were not read.** |
| `cdn.ielts.org/Sample-tests/ielts-academic-writing-sample-tasks-2023.pdf` | OK: "IELTS Academic Writing - Sample Tasks", 26 pages, created 2023-10-10, modified 2023-10-16 |
| Academic sample test page | OK. It links "Academic Writing - Sample candidate responses to parts 1 and 2 with band scores and examiner comments" (5 pages, 2023-04-06, modified 2023-06-16) |
| General Training sample test page | OK. It links the GT equivalent (3 pages, same dates) |
| Speaking sample tasks (linked from those pages) | OK: 7 pages, created 2023-10-10, modified 2026-09-14. Parts 1–3 with recordings and transcripts, **no band score** |
| Official scoring page (`ielts-scoring-in-detail`) | OK |
| Copyright and trade mark statement (`ielts.org/legal/…`) | OK |

### 3.2 Usage permission: the deciding fact
The official statement says the material is made available **"for your personal and non-commercial use only"**. It must not be used without written permission for **commercial purposes**, republished, or **modified**. The IELTS name and logos must not be used, copied or reproduced "in any way". Copyright is held by the IELTS Partners (British Council, IELTS Australia/IDP, Cambridge University Press & Assessment).

What that means for Jamy, a commercial product:
- Official descriptor or sample text must **not** be pasted into prompts, stored in the repository, sent to an AI provider, or shown in the app, **until the IELTS Partners grant written permission**. I read the files locally for this analysis only. They are not committed and were not sent to any model.
- The criteria *names*, task timings and word minimums are facts about the test and can be described in Jamy's own words. Paraphrased rubrics must be **Jamy-authored**, not modified copies of the descriptors.
- Product wording: "IELTS-style practice", "estimated band". Never "official", never the IELTS logo. The trade-mark use of the word "IELTS" in Jamy's own marketing should get legal advice.
- **Founder action:** request written permission through the IELTS copyright request form (for descriptors, sample tasks and the scored samples, for internal calibration) or through a licensed publisher. Until then, calibration has to use Jamy's own consented, mentor- or examiner-marked data.

### 3.3 Facts confirmed from the official pages (paraphrased)
- **Writing:**
  - Task 1 is marked on Task Achievement, Coherence and Cohesion, Lexical Resource, and Grammatical Range and Accuracy; Task 2 uses Task Response in place of Task Achievement.
  - Each task is marked on its own, with the criteria weighted equally, and the task score is their average.
  - **Task 2 carries more weight than Task 1.**
  - Scores may be whole or half bands.
  - Responses are penalised if partly or wholly plagiarised, or not written as connected text (bullet points or notes).
  - Academic Task 1 describes visual input (graph, table, chart, diagram, map, process), at least 150 words in about 20 minutes. General Training Task 1 is a letter, with the same minimum. Task 2 is at least 250 words in about 40 minutes.
- **Speaking:** Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, and Pronunciation, weighted equally; the Speaking score is their average. Part 1 is an interview; Part 2 is a long turn with 1 minute to prepare and 1–2 minutes to speak; Part 3 is a two-way discussion.
- **Overall band:** the mean of the four skill bands, rounded to the nearest half band.
- **Not confirmed (descriptors unavailable):**
  - how the task average and the Task 2 weighting become the Writing band;
  - the rounding inside a task;
  - the wording of each band.

## 4. Current prompts against the official criteria: gaps
Covers `src/lib/assessment/prompt.ts` (engine, `assess-2026-12.1`) and `src/lib/ai/writing-feedback.ts` / `speaking-feedback.ts` (mentor drafts).

| # | Gap | Where | Severity |
|---|---|---|---|
| G1 | **No task type.** The engine does not know whether an answer is Academic Task 1, General Training Task 1 or Task 2. It tells the model it "may" use Task Achievement for "short-answer or Task 1 style" questions, and the validator accepts either name (`validate.ts:82`). | `prompt.ts` `writingPrompt` | High |
| G2 | **Academic Task 1 visual is not given to the model.** Questions carry text only (`prompt`, optional `passage`). Task Achievement for Academic Task 1 is judged against the visual's data, so it can't be assessed fairly. | `questions.ts`, `engine.ts` | High |
| G3 | **General Training Task 1 letter requirements are not modelled**: purpose, tone or register for the recipient, and covering each bullet point. | `prompt.ts` | High |
| G4 | **"Overall band = criteria mean rounded DOWN"** is stated as a rule in all three prompts and enforced in `score.ts`. The official pages say equal weighting and average, with whole or half bands; they don't say round down. This is a Jamy convention and must be labelled as one (configurable, see 5.3). | `prompt.ts` COMMON_RULES, `writing-feedback.ts`, `score.ts` | Medium |
| G5 | **No Task 2 weighting** when one homework or mock holds both tasks: the score uses `marks` per question (`app.assessment_score`). The official pages say only "more weight", without a published ratio, so a ratio would be a Jamy convention too. | `0078` `app.assessment_score` | Medium (mocks) |
| G6 | **Descriptors come from the model's memory** ("Use the public IELTS band descriptors"), with no versioned rubric. Results can drift with the model, and you can't audit what standard was applied. | all three prompts | High |
| G7 | **Penalties not covered:** plagiarism or memorised text, note or bullet form, copying the prompt. Only `too_short` and the injection check exist. | `validate.ts`, `prompt.ts` | Medium |
| G8 | **Speaking is per recording, not per part.** There is no Part 1/2/3 structure, no Part 2 preparation and long-turn timing, and no whole-test rating. One 1–2 minute answer is rated as if it were a full Speaking test. | `prompt.ts` `speakingPrompt`, question model | High |
| G9 | **Pronunciation evidence is not recorded.** The engine sends audio (good), but the output doesn't say a band came from audio. Nothing stops a transcript-only path from giving a Pronunciation band. | `engine.ts`, `validate.ts` | High (your rule: no pronunciation from text) |
| G10 | **The "experienced IELTS examiner" persona** invites output that reads as official. The student UI already says "Estimated IELTS band", which is good. | prompts, UI copy | Low |
| G11 | **Two prompt families with different rules** (R10). The mentor draft has word limits and the "strict, most learners 4.5–7" prior; the engine has neither. | as above | Medium |

## 5. Rubric-based assessment architecture (proposal)
**This is prompt and rubric engineering with deterministic scoring and calibration. It is not model fine-tuning.** Fine-tuning would need a large licensed, examiner-scored corpus, which Jamy does not have; it is out of scope.

### 5.1 Task types (one registry, versioned)
| Code | Criteria | Input the model must get | Hard checks (server) |
|---|---|---|---|
| `w_ac_t1` | TA, CC, LR, GRA | prompt + **the visual (image) + its data table** | ≥ 150 words; no bullet or note form; no speculation beyond the data (rubric) |
| `w_gt_t1` | TA, CC, LR, GRA | prompt with the letter's situation, recipient and bullet points | ≥ 150 words; each bullet covered (rubric); register check |
| `w_t2` | TR, CC, LR, GRA | prompt | ≥ 250 words; position and support (rubric) |
| `s_p1` | FC, LR, GRA, P | interview questions + audio | audio present, duration, speech detected |
| `s_p2` | FC, LR, GRA, P | cue card + audio | 1–2 minute talk length |
| `s_p3` | FC, LR, GRA, P | discussion questions + audio | audio, duration |
| `s_full` | FC, LR, GRA, P | Parts 1–3 audio together | the whole-test rating comes from all three parts |

### 5.2 Separate, versioned artefacts
```
assessment_rubrics       (code, version, task_type, criteria[], band_guides jsonb, source, licence_status, created_by)
                          band_guides = Jamy-authored paraphrase per criterion per band, never official text
assessment_prompts       (id, version, task_type, rubric_version, system_template, output_schema, model_constraints)
assessment_scoring_rules (code, version, per_task: "mean" + rounding, combine: {w_t1, w_t2}, notes: "Jamy convention")
assessment_datasets      (id, split dev|holdout, task_type, source, consent, licence)  — outside git, see docs/CALIBRATION.md
```
- Every AI version stores `(rubric_version, prompt_version, scoring_rule_version, model)`. `prompt_version` is already stored; the others would be added.
- Rubrics and prompts are immutable once used. A change makes a new version, and a new version must pass calibration before it is switched on.
- **Speaking evidence rule:** Pronunciation needs `audio_evaluated = true` from an audio-capable model. Otherwise Pronunciation is null, the flag `pronunciation_not_assessed` is set, the result goes to a mentor, and the speaking band shows as incomplete. The validator enforces this.
- **Penalty and integrity signals**, all of which send the work to a mentor (never auto-release):
  - plagiarism or memorised text (overlap with the centre's earlier answers and known model answers);
  - note or bullet form;
  - copying the prompt;
  - under the word minimum (already exists).
- **Consolidation:** the mentor's "Draft feedback with AI" calls the same engine (R10, G11), so one essay gets one standard.

### 5.3 Scoring (in Postgres, deterministic)
- Per task: the mean of the four criteria, with a rounding rule kept as a **named, versioned Jamy convention**. Default: half band, rounded down, as now.
- Writing with both tasks: `(w1·T1 + w2·T2)/(w1+w2)`, with w2 > w1 as the official pages state. The exact weights are a Jamy convention to set after calibration; the default proposal is 1:2.
- A mock's overall band follows the official statement: mean of the skill bands, rounded to the nearest half.
- The homework percentage stays separate from the band, as now.

### 5.4 Calibration (extends `docs/CALIBRATION.md`)
- Per task type: a dev set (for prompt iteration) and a **holdout** set (only for the release decision, never looked at while tuning).
- Gate per task type: MAE, within-half-band rate, worst over-estimate, per-criterion MAE, and the gap to agreement between human raters (already in `scripts/calibration/metrics.mjs`), plus the adversarial probes.
- **Authorised data sources:**
  1. Jamy's own students' work, with consent, marked blind by two trained mentors, ideally one of them a certified examiner.
  2. Licensed examiner-scored scripts, only with written permission.
  3. The 6 public official scored samples, **only after permission**. Even then they are 6 overall bands with no per-criterion scores, and the documents say they are not definitive examples, so they could serve as an anchoring sanity check, not as calibration.

## 6. Calibration and benchmark results
**None. Nothing was measured, and nothing was invented.**
- Authorised examiner-scored samples available for Jamy's (commercial) use: **0**. The public official ones (6 writing, 0 speaking scored) are personal and non-commercial only.
- Jamy's own mentor-marked dataset: not yet provided (requested in Sprint A1).
- No real AI key in this environment, so real latency and cost were not measured either.

## 7. Question generation architecture
**Today:**
- `src/lib/ai/assignment-draft.ts` drafts homework, including `open` writing tasks.
- `src/lib/ai/test-draft.ts` drafts full Reading and Listening sections "in the official shape", with "original content only; never copy published tests".
- Answer keys go to `assignment_keys` on the server.
- There is no Writing or Speaking task generator with task-type rules.

**Proposal:**
```
task spec registry (Jamy-authored, per task type: timing, word minimum, structure, allowed visuals,
                    letter registers, cue-card shape, Part 3 link to Part 2 topic, CEFR difficulty bands)
      → generator (Gemini, structured output; topic + level + task type; "original only")
      → validator (deterministic): schema; task-type fields; word and bullet counts; visual data consistency
                   (numbers add up, units, the chart renders from the data); difficulty label vs CEFR
                   lexical profile; banned topics; duplicates in the centre's bank
      → originality check: n-gram/embedding overlap against Jamy's own bank and any licensed reference
                   set; above the threshold, rejected (official banks are not stored without a licence)
      → mentor review (existing assignment approval flow) → the bank
```
- **Academic Task 1:** the generator returns *data* (series, categories, units). Jamy renders the chart itself (SVG), so the model and the student see the same figures, and the data goes to the assessor (fixes G2). Process and map tasks are rendered from structured steps or features.
- **General Training Task 1:** situation, recipient, register (formal, semi-formal, informal), and exactly three bullet points.
- **Task 2:** a question type (opinion, discussion, advantages and disadvantages, problem and solution, two-part) and a topic.
- **Speaking:**
  - Part 1: 3 topics with 3–4 questions each.
  - Part 2: a cue card with a "describe…" task, 3–4 prompts and an "and explain…" line.
  - Part 3: 4–6 abstract questions linked to the Part 2 topic.
- **Answer keys:** Reading and Listening keys stay server-side (existing). Writing and Speaking have no key, only the rubric. A model answer, if offered, is labelled "AI-written example", with **no band claimed**.
- **Labelling everywhere:** "IELTS-style", "estimated band", never "official IELTS".

## 8. Remaining limitations and requirements
1. **Written permission from the IELTS Partners** before any official material (descriptors, sample tasks, scored samples) is used in prompts, calibration or the product.
2. **Band descriptor PDFs:** the official links return 404 today. Download them in a browser and share privately, or allow `cdn.craft.cloud` in this environment.
3. **Calibration data:** at least 80 written answers per Writing task type and 50 Speaking recordings, anonymised and consented, with two blind marks (as already requested).
4. **AI key and model price** for measuring real accuracy, latency and cost.
5. **Decisions** in 2.1 (academic manager, owners who teach, admin's academic access).
6. **Legal advice** on using the word "IELTS" in product and marketing copy.
7. Phase P2 changes what existing owners and admins can do, so check production usage (read-only) and plan a rollout before applying it.
