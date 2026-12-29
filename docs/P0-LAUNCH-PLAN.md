# P0 launch plan: 27 December 2026 – 15 January 2027

**29 December: the first pilot moved from 2 to 4 January (Monday), and AI marks start as a supervised beta. Current plan: `docs/RELEASE-JANUARY-4.md`.**

_Written 27 December 2026 (Tashkent). Nothing in it has been applied, deployed or paid. Costs are estimates from list prices: `node --no-warnings scripts/ai-budget.mjs` prints them, and its assumptions can be changed there._

**Changed on 27 December, and valid instead of sections 6 and 9 and the costs in section 4:** `docs/STAGING-RELEASE-PLAN.md` (the founder's decisions, staged calibration at $8, no paid library texts, 20 podcasts first). Token counts were measured there; the costs below were guesses and are too high. The thresholds are the same.

**Fixed dates:** 2 January, first pilot (MyFamily Edu). 3–9 January, monitoring. 10–15 January, second wave (Turon Ta'lim and others, if agreements are signed).

**P0, all of it:** AI Speaking Mock Examiner with contextual follow-ups; AI Speaking, Writing and Homework marking; AI homework generation; file extraction; Jamy Library; mentor review, approval and override.

## 1. Can all of it be ready on 2 January?
**Not all of it with confidence.** The software for every item is built. What is missing is proof on real student work, and approvals. One item, AI Speaking Assessment, will probably miss the date.

| P0 item | 2 January | What decides it | If it misses |
|---|---|---|---|
| Mentor review, approval, override | **Yes** | The release itself | — |
| AI homework generation | **Yes** | A paid check, 28–29 December | Another strict model, the same day |
| AI file extraction | **Yes** | The same check, with 10 real worksheets | The same |
| Speaking Mock Examiner, recorded voice | **Yes** | The voice chosen by 30 December | The phone's own voice until then |
| Contextual AI follow-ups | **Likely** | Section 5: hosts take our audio, 30 test questions pass | The teacher's follow-up is asked; AI ones by 5 January |
| AI Writing marks | **Possible, tight** | 80 consented answers by the evening of 28 December, both mentors done by the 30th | **5–6 January** |
| AI Homework marks | **Possible, tight** | The same gate; at least 20 of the 80 are homework answers | With Writing |
| AI Speaking marks | **Unlikely** | 50 consented recordings and two mentors' marks by the 30th | **8–9 January**, from recordings made in the pilot itself (section 7) |
| Jamy Library | **Yes, as it is today** | The pilot runs where the library is (section 2, decision 1) | New full mocks arrive 3–9 January |

If the data arrives late, no work of ours can win the days back: a mark nobody has checked against teachers is a guess. Until its gate passes, a type of work is marked by the mentor.

**Earliest date for the complete P0 scope:** 2 January only if every date in section 3 is met. **Realistic: 8–9 January**, before the second wave.

## 2. Decisions needed first
| # | Decision | By | Recommendation |
|---|---|---|---|
| 1 | **Where the pilot runs.** `main` and production are untouched and do not have this work. Staging has 0 library items and test data; production had 277 published items when last read (20 November) | 28 Dec | Production, with its own go-ahead on 31 December after staging has passed. Real students do not belong in a test system |
| 2 | Go-ahead for staging steps 1–8a of `docs/RELEASE-0090.md`, once the backup is verified | 28 Dec, noon | Calibration needs it too: every paid call is first registered in staging's database (0090–0092) |
| 3 | Go-ahead for the first paid checks, at most $3 | 28 Dec | Yes |
| 4 | Calibration size (section 6) and its money | 28 Dec | Recommended size; start with the minimum if the data comes slowly |
| 5 | A lawyer's answer: may students' texts and voices be processed abroad, where, and what must the consent say? | 29 Dec | Section 8 |

## 3. Day by day
Five tracks run side by side. **A** release (CTO, Claude), **B** data and mentors (founder, academic lead), **C** AI (Claude, founder for keys), **D** Library and voice, **E** the pilot centre.

| Day | A. Release | B. Data and mentors | C. AI | D. Library, voice | E. MyFamily Edu | Done when |
|---|---|---|---|---|---|---|
| **Sun 27 Dec** | CTO restores the staging backup, compares counts | Consent form to the lawyer; 4 mentors named; collecting starts | Recording converter built and tested (done); keys' limits set | 3 examiner voices shortlisted | Contact person, number of groups and students | Mentors and contact named |
| **Mon 28** | **Noon: backup verified.** Steps 1–4 on staging | **Evening: 80 written answers**, 25+ recordings, consent for each | — | Voice samples on two phones | Staff list, timetable, devices, internet checked | Staging on 0089 |
| **Tue 29** | 0090–0092 and app C on staging, all browser suites | Mentors mark writing; **50 recordings by the evening** | Paid checks: drafts, 10 worksheets, audio on every host. Follow-up test. Writing development run | Voice chosen; library content checked | Centre's data prepared for import | Staging regression passed; every host answered or was dropped |
| **Wed 30** | Production backup and restore test; server settings | **Evening: writing marks complete**; speaking marks begin | Writing: compare, choose the finalist | Examiner recordings for 4 tests | Staff training, 60 minutes | Finalist chosen |
| **Thu 31** | **Go or no-go for production.** If go: migrations, app | Speaking marks; mentors rate the finalist's comments | **Writing gate.** If passed: release with 0093, on staging | 2 speaking and 2 writing tests approved | Student logins handed out | Gate report signed: pass or fail |
| **Fri 1 Jan** (holiday: confirm who works) | Production checked in every role; code frozen at 18:00 | Speaking marks complete, if they can be | If passed and approved: writing and homework marks on in production, with 3 real answers | — | Rehearsal with 3 staff and 3 students | One full lesson flow on real phones |
| **Sat 2 Jan** | Watch errors all day | — | Watch cost and the queue | — | **First pilot** | Every student handed in one piece of work |

**The critical path:** backup verified → 0090–0092 on staging → 80 consented answers → two mentors' marks → development run → gate → release → production. A day lost in any of these moves AI marks by a day. It does **not** move the pilot: that needs only track A, E and decision 1.

**Stop points.** 28 December, noon, no verified backup: the date itself is in danger, tell everyone the same hour. 28 December, evening, fewer than 80 answers: Writing moves to 5–6 January. 31 December, no go for production: the pilot has no safe place to run.

## 4. The strongest eligible providers
Read on 26 December 2026 from OpenRouter's public list. "Strict" means: listed as zero retention **and** without Safety Retention. The app reads this list again before a request with students' work, and sends nothing without a strict host.

| Work | Candidates, strongest first by general ability | Strict host | Cost for one | Decided by |
|---|---|---|---|---|
| Writing, homework | **Claude Opus 5.5** (new) | Google Vertex | $0.038 | Calibration. General ability is no proof of good marking: a cheaper one wins only if it is as accurate |
| | GPT-6.1 Sol; Claude Sonnet 5.6 | Azure; Google Vertex | $0.019 | |
| | GPT-6.1 Terra | Azure | $0.010 | |
| | Mistral Large 4 | Mistral, France | $0.005 | |
| Hearing the recording: pronunciation, transcript | **Voxtral Small** (made for speech); **MiMo V2.6 Pro**; **Muse Spark Open** (new, made for coding) | Mistral, France; DeepInfra, Inworld; Modal, Together, Fireworks | $0.003–0.016 for 2 minutes | Calibration |
| | Azure Speech (evidence only, no band) | Microsoft, directly | about $0.043 for 2 minutes | Optional |
| Language of a spoken answer | The five writing models | as above | $0.004–0.035 | Calibration |
| Follow-up questions | Voxtral or MiMo | as above | $0.002–0.010 | Section 5 |
| Homework generation | Mistral Large 4; if teachers reject more than 1 draft in 5: GPT-6.1 Sol | Mistral; Azure | $0.007; about $0.03 | Teachers, 10 drafts |
| File extraction | GPT-6.1 Terra (reads PDF); then Sol | Azure | $0.025; $0.05 | 10 real worksheets, 95% of questions right |
| Library texts (no student data) | GPT-6.1 Sol | Azure | about $0.09 a section | Jamy's own review |

- **Not eligible:** every Gemini and GPT-Audio model (Safety Retention, or not listed). Gemini 3.7 Flash also retires on 28 January 2027. The drafting workspace is strict too, so set `AI_LIBRARY_MODEL=openai/gpt-6.1-sol`.
- GPT-6 Astra is strict on Azure at $10 / $50 per million, about $0.10 an essay. Left out: try it only if all five fail.
- **Speech is the thin spot:** three models, none known to mark IELTS pronunciation well. If all three fail, the AI gives Fluency, Lexical Resource and Grammar only after a design change that needs approval, and the mentor gives Pronunciation.

## 5. The Speaking pipeline
Built, tested with stand-ins and a real browser. Never run with a real provider.

1. **Examiner:** one voice records each question once (Fish Audio); all students hear the same recording.
2. **Answer:** the phone records WebM, Ogg or MP4; the original is kept unchanged.
3. **Converter (new):** `src/lib/assessment/speech/convert.ts` makes a WAV copy, because no strict host is known to take phone formats. Marking, follow-ups and calibration use the same one, so a model is calibrated on exactly what it will hear. This was the largest technical blocker.
4. **Follow-up:** the model hears the answer and asks one question about it, within 6 seconds. A question that is late, unclear or gives a mark is dropped and the teacher's own is asked.
5. **Evidence:** a speech model writes the transcript and judges Pronunciation from the sound.
6. **Language:** a text model judges the other three criteria. It does not hear the student and is not asked about pronunciation.
7. **Mentor:** listens, approves or changes. The student sees an estimated band only after that.

**Follow-ups may be switched on when**, on 30 recordings made by adult staff: at least 27 of 30 questions fit the answer and the level (two mentors), none is improper, and at least 27 of 30 arrive in time on staging. They give no marks, so they need no band calibration. They do need confirmed privacy, `AI_FOLLOWUP_MODEL` and the switch on `/platform/ai`.

## 6. Calibration
The method and commands are in `docs/CALIBRATION.md`. The same thresholds hold for every size. A larger size does not make passing easier: it makes the answer more certain.

| | Minimum | Recommended | Full |
|---|---|---|---|
| Written answers (at least a quarter homework) | 80 | 120 | 240 |
| Recordings | 50 | 80 | 160 |
| Held back for the gate | 50 + 31 | 75 + 50 | 150 + 100 |
| Mentors per answer | 2 | 2, a third where they differ by 1 band or more | 3 |
| Answers marked three times | 10 | 15 | 30 |
| "80% within half a band" is known to within | ± 11 points | ± 9 | ± 6 |
| Writing, AI cost | $5.40 | $8.10 | $16.30 |
| Speaking, AI cost | $5.10 | $8.00 | $15.90 |
| Trap answers | $0.60 | $0.60 | $0.60 |
| **AI budget with 30% spare** | **$15** | **$22** | **$43** |
| Mentor time in all | about 25–30 hours | about 40–45 | about 120 |
| Good for | AI marks that a mentor approves | The same, with fewer surprises | Considering automatic release, later |

**Assumptions:** an essay 2,100 tokens in and 1,500 out; a recording of 110 seconds; all five writers, three speech models and four language judges in development; the dearest finalist at the gate. Without Opus the minimum is about $6.

**To pass (writing and speaking separately):** mean error at most 0.5 band; at least 80% within half a band; error at most 0.25 band more than between the two mentors; each criterion at most 0.75; systematic over- or under-marking at most 0.25; no answer 1.5 bands too high; the same answer marked again within 0.25; first-language groups at most 0.5 apart; comments rated at least 4.0 for correctness; all traps caught.

**Making it faster without weakening it**
- **Four mentors, not two:** each blind sheet (A and B) is split in half between two people. Every answer still gets two independent marks. About 7 hours each.
- Writing and speaking go through the gate separately. Writing does not wait.
- All candidates on the first 10 development answers; those clearly behind stop there.
- MyFamily's own past work, with consent, is the best source: the same students, the same level.

## 7. Recovery plan
| If | Then | New date |
|---|---|---|
| Fewer than 80 answers by 28 December | Collect until 1 January, mark 2–3, development and gate 4 | Writing, homework: 5–6 January |
| Fewer than 50 recordings by 29 December (expected) | **The pilot is the source:** consented speaking tests on 2–4 January, two mentors mark 4–6, development and gate 7, staging and approval 8 | Speaking: 8–9 January |
| Every candidate fails the gate | Fix the prompts on development answers, new holdout answers: 50 written or 31 spoken | about 5 days later |
| No strict host takes our audio | Another speech provider with a no-storage agreement | Not before the second wave; said at once |
| A provider leaves the strict list | The app stops sending by itself, jobs wait, mentors mark | The runner-up needs its own gate result |

## 8. Privacy
- **Consent before collection**, in writing: the student, or a parent for a minor. It names AI processing abroad and calibration as separate choices. Saying no costs the student nothing.
- **Uzbek law, for the lawyer.** Reports say the March 2026 law keeps only biometric, genetic and telecom subscriber data inside the country, and that Resolution 415 (in force 3 August 2026) lists 49 approved countries. Sources **disagree on whether the United States is on it**; the text was not read. Ask: is a voice recording, not used to identify anyone, biometric data? Are Azure, Google Vertex and the US hosts allowed? Is separate consent needed for each transfer?
- If only the EU is allowed: Mistral Large 4 and Voxtral, both on Mistral's own host (France), are the first choice to confirm. The set-up then has no second supplier.
- `AI_STUDENT_PRIVACY=confirmed` is set only after: strict retention confirmed in the account, the lawyer's answer, the consent form in use, the privacy policy updated (including the exception for child-abuse material).
- Calibration data stays on the founder's or CTO's computer. It is never put in the repository or sent to this assistant.

## 9. Budget
| | Lowest | Recommended | Assumes |
|---|---|---|---|
| Development and staging checks | $3 | $8 | 30 drafts, 10–20 worksheets, 100 follow-ups, 100 test marks |
| Calibration | $15 | $22 | Section 6 |
| Library | $8 | $19 | Lowest: 4 reading and 4 listening mocks. Recommended: also 60 podcasts. All 195 missing podcasts: $44. With 30% spare; voices $15 per million bytes |

**A 30-day pilot**, by who wins the calibration:

| Students | Lean | Middle | High | Ceiling |
|---|---|---|---|---|
| 50 | $12 | $29 | $45 | $80 |
| 100 | $25 | $57 | $91 | $159 |
| 200 | $49 | $114 | $181 | $318 |
| One student's marks | $0.22 | $0.54 | $0.88 | $1.57 |

- **Lean:** Mistral marks, MiMo hears. **Middle:** Terra and Voxtral. **High:** Sol and Voxtral. **Ceiling:** Opus and Muse.
- **One student in 30 days:** 4 essays, 8 short homework answers, 2 speaking tests (10 answers of 55 seconds, 2 AI follow-ups), 4 spoken homework answers of a minute.
- **A group of 10:** 12 AI drafts, half of them made twice, and 3 worksheets. **A centre:** 6 speaking tests recorded. 15% added for repeats.
- Not in it: Supabase, Vercel, mentors' pay, Azure Speech, payment fees.

**Everything, first pilot of 50 students:** about **$38 at the lowest** (Lean), **about $95 recommended** (High). With 100 students $140, with 200 $230. The second wave comes on top, at the table's rates.

**What is there today:** a $12 workspace limit, keys of $5, $3, $1, $1 and $1, and a $30 limit in the app. That covers the checks and a minimum calibration **without Opus** (about $6; the Writing key then needs $4). It does not cover the recommended calibration or a month of pilot, and those need the app's own $30 limit raised too. Until money is secured, nothing here assumes it: the app stops at its limit, work waits for the mentor, nothing is lost.

## 10. Switching AI marking on, with mentor approval
For Writing and Homework first; the same again for Speaking.

1. `cal report` says **PASS** for the finalist. The founder approves it in writing, with the report kept.
2. Claude adds the release (for example `assess-2027-01.1`) in `release.ts` and `engines.ts`, and copies `supabase/templates/engine_release.sql` to migration **0093** with its rollback. A part that has not passed stays empty: that work goes to the mentor.
3. Full local regression. This switch, and the way back, is already rehearsed with a release of three models in `tests/ts/assessment.db.e2e.mjs`.
4. **Staging, after a go-ahead:** the app first, then 0093. Three real answers of each kind; a mentor approves one, changes one, marks one alone. Costs compared with OpenRouter.
5. `AI_STUDENT_PRIVACY=confirmed` (section 8). Key limits and the app's overall limit set to the approved money.
6. `/platform/ai`: the centre's plan gets marking. **Automatic release stays not allowed for the centre.** The database then refuses it, whatever the centre's owner chooses, so every result waits for a mentor.
7. For Speaking only: the switch "AI marks speaking" on `/platform/ai`, with the reason written down.
8. Production: the same steps, with their own go-ahead.

**To stop at once:** switch marking off in the centre's plan, or speaking on `/platform/ai`. No deployment is needed, waiting jobs stop and mentors go on. To go back to the older release: `engine_release.down.sql`.

## 11. 3–15 January
**Every day, 3–9 January:** results changed by mentors and by how much; minutes per answer against before; failed or waiting jobs; cost per student; follow-ups late or dropped; teachers' notes.

**Switch AI marks off the same day if**, in any 30 results: more than a quarter are changed by a band or more, or two are 1.5 bands too high; or any student's work reaches a host that is not strict.

| | |
|---|---|
| 3–5 January | Problems fixed within a day; Writing gate if it moved |
| 6–8 January | Speaking gate and release; prices per student from real use |
| **9 January** | **Go or no-go for the second wave:** no open privacy or security problem, marking switched on or a dated plan, real cost per student known, money for the new students secured |
| 10–15 January | Turon Ta'lim and others, one centre at a time, a day between |

## 12. What the founder has to do
| By | Action |
|---|---|
| **27 Dec** | Name 4 mentors and the contact at MyFamily; ask for its number of students. Send the consent form to a lawyer. Ask the CTO for the backup result |
| **28 Dec** | Decisions 1–4 of section 2. OpenRouter for the recommended calibration: workspace $35, Writing key $12, Speaking key $12 (or leave them, and calibrate at the minimum without Opus) |
| **28–29 Dec** | 80 written answers, 50 recordings, consent for each; a computer for the calibration with Node 22, the repository, the two keys and staging's secret |
| **29 Dec** | Choose the voice (`FISH_EXAMINER_VOICE`); check the Fish balance, $5 at least |
| **30 Dec** | **Production** keys, separate from staging: 5 OpenRouter keys, `CENTRE_TTS_FISH_API_KEY`; `AI_REQUIRE_FEATURE_KEYS=on`. For the Library `AI_LIBRARY_TEXT_OPENROUTER_API_KEY`, `LIBRARY_TTS_FISH_API_KEY`, `AI_LIBRARY_MODEL` |
| **31 Dec** | Sign the gate report; go or no-go for production |

**Staging's settings, checked by name on 27 December:** the five AI keys and `CENTRE_TTS_FISH_API_KEY` are there. `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_MODEL` and `AI_STUDENT_PRIVACY` are not, as it should be. **Because the Fish key is there, app B could make paid recordings before 0090 limits them:** use no recording button until step 7. Missing: `AI_REQUIRE_FEATURE_KEYS`, `AI_FOLLOWUP_MODEL`, the library keys.

**Not possible for Claude:** production could not be read from this session, so its migrations (expected: 0077) and library counts are from the notes and must be checked before 31 December.
