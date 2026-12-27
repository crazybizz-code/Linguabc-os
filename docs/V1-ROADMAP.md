# V1 roadmap

**Target: V1 by 15 January 2027** (confirmed by the owner on 2026-11-19).

## Launch gate (owner, 2026-11-20)
V1 is **not given to any centre** until every item below is done. All of it is due by 15 January 2027.

**1. Every section of the Base44 prototype** (`lingu-core-flow.base44.app`) exists in the real app.
   **Built 2026-11-20, merged in PR #32 and live 2026-11-21:** per-role menus; staff Notifications inbox, Schedule, Profile (password, two-step sign-in), group and branch pages, Parents, Mentors, Academic analytics, Reports (0027), Settings; student My plan and Practice (0028); parent Homework and Notifications; MFA. Not built: a separate parent "Child" tab (Home and Profile cover it). Missing as of the morning of 2026-11-20:
- Staff: Parents, Reports, Settings, Notifications inbox page, Schedule, Mentors, Academic analytics, Profile, MFA (two-step sign-in), a page per group (`/groups/[id]`), a page per branch (`/branches/[id]`)
- Student: My plan, Practice (reading and listening drills)
- Parent: Homework, Notifications, Child
- Per-role menus as in the prototype (Owner, Administrator, Academic manager, Mentor), instead of one shared menu with items hidden per role
- **Roles in order (owner, 2026-11-20):** set up the owner, admin, mentor, student and parent sections one by one, and review how each role gets into the platform (sign-up, invite code, sign-in by email or phone, where each lands).

**2. Library content at launch:**
- [ ] **At least 5 full mock tests** for reading and 5 for listening: IELTS Academic, 40 questions each, published in `library_tests`. Today there is 1 of each.
- [ ] Listening mocks sound like the real exam: each part opens with the spoken instructions ("This is an IELTS Listening test... Part One... you have some time to look at questions 1 to 5"), has silent reading time, a break in the middle (Parts 1-3) and check time at the end. A part lasts about 6-8 minutes. The existing test's parts are about 3 minutes and start straight away: add the instructions in the editor and record again.
- [ ] Library import built (0094, branch `claude/library-importer`), not applied: `docs/LIBRARY-IMPORT.md`
- [ ] **As many podcasts as articles** (owner, 2026-11-20). Tool built: `/platform/podcasts` (0025), AI drafts the episode, Fish records it with `FISH_AUDIO_PODCAST_MODEL` (owner chose S2.1 Pro), admin checks and publishes. Library today has no A1, C1 or C2 items at all. Articles (236 published) are good as they are; the 41 podcasts are good too. The rest are **made by Jamy with Fish Audio**, at every level from A1 to C2, with enough variety at each level.
- [ ] Reading and listening sections and passages with questions for homework. Target count: to be set by the owner.

**3. Homework creation works well in all 3 ways:**
- [ ] Upload a worksheet (PDF, DOCX, TXT): questions are extracted correctly
- [ ] Pick from the Jamy library
- [ ] Create with AI (skill, level, question count), with answers, and audio for listening
Each one is checked end to end in a QA centre before launch.

**4. Security:** the two pre-launch blockers below.

## Done (merged to `main`)
| PR | Merged | What |
|---|---|---|
| #1 | 2026-11-18 | V1 schema: 23 tables, RLS for six roles, 15 RPCs, append-only ledger, booking-clash constraints, views, audit log, SQL tests |
| #2 | 2026-11-18 | Next.js app with Supabase auth: login, register, join, password reset |
| #3 | 2026-11-18 | Runs without env setup (public Supabase defaults, Vercel URL detection) |
| #4 | 2026-11-18 | Branded auth emails with links on `app.linguabc.xyz` |
| #5 | 2026-11-18 | Staff workspace: overview, branches, groups and courses, students (5-step wizard), staff invites |
| #6 | 2026-11-18 | Student 360, attendance marking, payments desk and receipts |
| #7 | 2026-11-18 | Owner panel in UZ/RU/EN; Click and Payme marked "Soon" |
| #8 | 2026-11-18 | Parent and student portals |
| #9 | 2026-11-18 | Mock sessions and band entry |
| #10 | 2026-11-18 | Homework 1: Jamy library (277 items) and assigning |
| #11 | 2026-11-18 | Homework 2: student work, auto-marking, mentor review |
| #12 | 2026-11-18 | Homework 3: worksheet upload and AI creation, approval |
| #13 | 2026-11-18 | OpenRouter as an alternative AI provider |
| #14 | 2026-11-18 | AI token caps and usage accounting |
| #15 | 2026-11-19 | Frankfurt region, loading states, owner menu |
| #16 | 2026-11-19 | Settings marked "Soon" |
| #17 | 2026-11-19 | IELTS question types with database marking; vocabulary cue cards |
| #20 | 2026-11-20 | Listening: Fish Audio recordings in a private bucket, voice per speaker |
| #21 | 2026-11-20 | AI drafts always carry their answers (required `key` field) |
| #22 | 2026-11-20 | Mock engine A: Jamy library tests (admin tool, 0018) |
| #23 | 2026-11-20 | Fish Audio: lower sampling (temperature 0.3) so a voice stays steady across lines |
| #24 | 2026-11-20 | Mock engine B: online IELTS mocks (exam mode, auto-marking, mentor release, 0019) |
| #25 | 2026-11-20 | Exam: listening plays at start (fix found in QA); three-colour highlighting |
| #26 | 2026-11-20 | Exam: highlight gap-fill sentences and options |
| #27 | 2026-11-20 | Mock lockdown: leaving ends the part with 0, staff notified (0020) |
| #28 | 2026-11-20 | Live staff notifications (Realtime, toast); notice names the student and group (0021) |
| #29 | 2026-11-20 | Basic progress: Student 360 tab, student and parent pages, staff overview |

## Current milestone: wrapping up the IELTS engine
- [x] PR #17 merged and deployed to production
- [x] Cue cards checked on a library-based homework: the data path under RLS, and the owner's visual check in the browser (2026-11-19)
- [x] QA centre `qa-q-centre` and its users `qa.q.%@linguabc.test` deleted (2026-11-19)

The milestone is complete.

## Current milestone: Fish Audio / AI listening (started 2026-11-20)
- [x] Storage decided: private Supabase bucket `listening-audio`, signed URLs (owner, 2026-11-20)
- [x] Migration 0017, SQL test section 18 (passes locally)
- [x] Fish Audio client, "Generate audio" in the listening draft editor, playback for staff and students, transcript after submitting
- [x] PR #20 merged (2026-11-20)
- [x] 0017 applied to production (2026-11-20)
- [x] `FISH_AUDIO_API_KEY` set in Vercel (owner, 2026-11-20); six voices chosen, defaults in code
- [x] SQL check as each role on production, in one transaction that was rolled back (nothing left behind)
- [x] Owner's UI check (2026-11-20): a B2 gap-fill listening with 6 questions, a two-speaker conversation recorded by Fish Audio. The live API works.

The milestone is complete. Next: the mock engine.

## Remaining V1 work, in order
The owner confirmed this order on 2026-11-19.

1. **Fish Audio / AI listening.** Fish Audio integration; AI-generated listening sections with audio.
2. **Mock engine:** online mocks, with reading and listening taken in the app. Today mocks are scheduled and band results are typed in by hand.
   Owner's rules (2026-11-20):
   - Reading and listening are marked by the database the moment the student submits, **but the result goes to the mentor first, not the student.**
   - The mentor sees the reading and listening bands, adds the speaking and writing bands they marked themselves, then **releases the full result** (all four bands and the overall band) to the student and parent.
   - Homework is different: when a full listening or reading test, a single section or a single passage is set as homework, the student sees the result as soon as they submit (as today).
   - **Content:** homework is made by the centre (AI or upload), and centres may also use Jamy library tests. **Full mocks use Jamy library tests only.** The mentor previews the library's full reading and listening tests and picks the one they like for the session.
   - **IELTS Academic** band tables for reading and listening (40 questions each).
   - **Online mocks (PR B, built 2026-11-20):** 0019, the exam screen, test choice on the session page, release. The decimal-marking fix is included.
   - **Content tool (PR A, built 2026-11-20):** Jamy admins write full tests at `/platform/tests` (AI drafts each section, Fish records listening, admin edits and publishes). Migration 0018.
   - **Easy to hard (owner, 2026-11-20):** every test rises in difficulty, from listening Part 1 to Part 4 and from reading Passage 1 to Passage 3, and within each section. The AI prompt requires it, and human-written tests follow it.
   - **Full IELTS exam mode (owner, 2026-11-20):** students take mocks in a locked, full-screen screen that looks like the real computer-delivered IELTS:
     - a header with the timer;
     - the passage and questions side by side;
     - a question navigator at the bottom;
     - flag for review;
     - no leaving the test. Leaving full screen or switching tabs is recorded and warned.
   - **Timed like the exam:** listening audio plays once with no pausing, then 2 minutes to check; reading is 60 minutes. Answers submit automatically when time runs out, and the deadline is enforced on the server.
   - **Speaking Examiner, part of V1:** built, not deployed: a recorded examiner's voice, the author's follow-up questions, marking by the mentor with the four criteria. AI follow-ups and AI marks are built and switched off: `docs/SPEAKING-EXAMINER-PLAN.md`.
3. **Basic progress:**
   - Student 360 academic and administrative history
   - homework completion and results
   - mock history and results
   - attendance history
   - basic trends

   Advanced adaptive intelligence comes later.
   **Merged on 2026-11-20 (#29):** Student 360 Progress tab, student and parent Progress pages, staff `/progress` list. No migration.
4. **In-app notifications** for attendance, payments, homework, mock sessions and schedule changes. SMS, Telegram and push delivery come later.
   **Built on 2026-11-20:** 0022 triggers and a bell for staff, students and parents (live, translated). PR pending.
5. ~~**Click payments.**~~ **Not in V1** (owner, 2026-11-20). In V1 parents are only **told about payments**: in-app reminders before a fee is due and when it is overdue. The centre records payments at the desk as today. Online payment (Click first, then Payme and Uzum behind one provider interface) moves to V2.
   **Built 2026-11-20 (0026):** reminders 3 days before the due date and weekly while overdue, sent daily at 09:00 Tashkent by pg_cron (`app.send_payment_reminders`); a Remind button on the payments desk (once a day per invoice); an amount-to-pay banner on the parent and student payments pages. SQL section 26.
6. **Settings, reports and the rest of V1:** settings, Excel import, the staff-side parents page, reports, and whatever else V1 still needs.

### Pre-launch blockers (security)
Both must be fixed before V1 goes live. Details in `SECURITY.md`.
- [x] Unused invite codes never expire. Fixed in 0023 (14-day codes, "New link"); SQL section 23. Applied to production on 2026-11-20.
- [x] Answer keys are visible to every mentor in the centre, not only the mentor of the group. Fixed in 0024; SQL section 24. Applied to production on 2026-11-20.

## Known dependencies
**Fish Audio**
- The owner has an account; the key goes in Vercel as `FISH_AUDIO_API_KEY`. The six voices the owner chose are the defaults in `src/lib/ai/fish.ts`; `FISH_AUDIO_VOICES` overrides them.
- The request format (`POST /v1/tts`, `model` header, JSON body) was written from memory: the docs site was unreachable from the build environment. It worked on the first live call (2026-11-20).
- Audio is stored in the private `listening-audio` bucket (see `ARCHITECTURE.md` → Storage).

**Click payments**
- Needs a Click merchant account and credentials, and a way to test against it (a sandbox, if Click offers one).
- The provider should sit behind a common interface (create a payment, verify a callback) so Payme and Uzum can be added later.
- The payment is marked paid only after the server verifies it with the provider (signature or callback check). It's then written through `record_payment`, so the existing ledger rules apply.
- The current "V2" refusal of Click and Payme in the UI and server has to change.

**In-app notifications**
- The `notifications` table (with the `in_app` channel) exists but nothing writes to it. The triggers have to hook into the attendance, payment, homework, mock and schedule flows.

**AI**
- Listening scripts and online-mock content build on the AI drafting pipeline (`src/lib/ai/`). That pipeline only works in production if `OPENROUTER_API_KEY` or `GEMINI_API_KEY` is set in Vercel, which isn't verified.

**Online mocks**
- Build on the 0016 question types and database marking, plus the listening audio from phase 1.

**Excel import**
- Needs a library to read spreadsheets. None is installed.
- Should go through the existing transactional RPCs (`create_student`, and so on) so RLS and validation still apply.

**Environment**
- QA runs on production because there's no staging. A staging Supabase project would make payment, online-mock and import testing safer.

## After the launch: decided, not started
- **Mark a speaking test by part, not by answer** (founder, 27 December 2026). One hearing and one judgement for each of the three parts instead of 22 calls: about $0.12 instead of $0.21 a test with GPT-6.1 Sol and Voxtral, and closer to how IELTS judges the whole performance. It is another engine: a new version, its own calibration on whole tests with new held-out answers, and the same thresholds. Until it passes, the engine that marks by answer stays.
- **More podcasts** than the first 20, step by step. The scripts come from the subscriptions.
- **`mark_attendance` compares UTC dates** (found 27 December 2026): use the date in Asia/Tashkent. Matters only for lessons before 05:00.
