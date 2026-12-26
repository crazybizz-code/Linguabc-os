# Speaking Examiner: follow-up questions and a recorded voice

_26 December 2026. **Built** (migration 0092, `src/lib/speaking-exam/`), tested with a fake AI and a fake voice. Not deployed. AI follow-ups are switched off in the database; the author's own follow-ups and the recorded voice need no AI at test time._

## What a student gets
| Part | Now |
|---|---|
| Part 1 | Fixed questions, as in the real test |
| Part 2 | The card, 1 minute to prepare, up to 2 minutes to talk, **then one short question** |
| Part 3 | The author's questions, **each may be followed by one more** |
| Voice | **One recorded examiner** for everybody; without a recording the device's own English voice; without that, the text |

At most 4 follow-ups and 14 questions in a test. The original recording of every answer is kept and marked, answers are final, a reload goes on where it stopped, 45 minutes at most.

## The recorded voice
- "Record the examiner's voice" is on the page of an approved speaking test. It records **only the lines that have no recording yet**, in one paid request (`claim_ai_once`, kind `audio`): the centre's plan, its budget, the overall limit, never twice.
- A recording belongs to its words, the voice and the voice model (`examiner_clips`, SHA-256). The same question in another test of that centre is free. Centres never share recordings.
- Files are in the private bucket `examiner-voice`. Links are made only after the student has started the test.
- If one line fails, the lines before it stay and are paid once. If a recording does not start within 3 seconds, the device's voice takes over. Nothing can stop a test.
- Cost: about 1,500 bytes a test at Fish Audio's $15 a million: **about $0.02 once**, however many students take it.
- `FISH_EXAMINER_VOICE` names the voice (one of `FISH_AUDIO_VOICES`); unset, it is the first of the list. **Choose it by ear before recording real tests:** another voice means recording again.

## Follow-up questions
Every follow-up has its **place**, and the author's own question stands there as the spare. When AI follow-ups are on:

1. The student's last answer is saved.
2. The server asks the database (`claim_followup`): switched on, this place, answered before it, not tried yet, within the plan, the centre's budget and the overall limit. **One paid try for each place, ever.**
3. The model hears that recording and writes one question. The server checks it: one English sentence, 3 to 25 words, a question mark, nothing asked before, no marks, praise, instructions or links. What the student says is material, never an instruction.
4. It counts only if it arrives before the spare was asked (`save_followup`). It is spoken with the device's voice.
5. **Not ready in 6 seconds, refused, over a limit or not a good question: the spare is asked.** The student sees no error. A late answer is thrown away and its cost still recorded.

What was really asked is what is marked and what the mentor and the student see ("follow-up, asked by the AI").

**To switch them on** (`/platform/ai`, with a reason in the audit log), all of these:
- `AI_FOLLOWUP_MODEL` is a model in `src/lib/ai/routes.ts` that takes recordings, with a strict zero-retention host. Voxtral, MiMo and Muse Spark take WAV, not what browsers record: `src/lib/assessment/speech/convert.ts` makes a copy. If it cannot, the spare is asked and nothing is paid. Whether each host accepts it is shown only by a first paid call.
- `AI_STUDENT_PRIVACY=confirmed`.
- 30 real follow-ups read by two mentors who do not know which are spares: at least 27 natural and about what was said.
- 9 of 10 ready within 6 seconds on staging.

Cost, not measured: with Voxtral or MiMo below $0.02 for a two-minute answer, so under $0.08 a test with 4.

## Still to do
| What | Who |
|---|---|
| Choose the voice, record one test, listen on an iPhone and an Android phone | founder and a mentor; about $0.02 |
| Convert recordings to WAV (in the browser beside the original, or on the server) | development; also needed for AI marks |
| The switch-on list above | after calibration |

Not in V1: a spoken conversation in real time, interruptions, an animated examiner.
