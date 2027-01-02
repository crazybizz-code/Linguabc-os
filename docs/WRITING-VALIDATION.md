# Validating the AI Writing Examiner

_2 January 2027. Prepared, not run: no paid request has been sent. Background: `ASSESSMENT-ENGINE.md`; the accuracy gate: `CALIBRATION.md`._

## What is shown by what
| Question | Shown by | Expected answers come from |
|---|---|---|
| Does it work, read charts, resist orders? | `ai-prelaunch.mjs`: 22 samples, 12 traps. The database needs this to allow the beta | **Two teachers' blind marks**, not the ranges in `prelaunch/samples.json`: an AI proposed those |
| Chart accuracy, rubric, corrections, steering, steadiness | `writing-validation.mjs`: 36 cases, 44 calls | Nobody's bands. Each case is compared with the same work unchanged, with the picture's figures, or with mistakes put in on purpose |
| Are the comments true and useful? | Two teachers, on the page that `report` makes | Teachers |
| **How accurate are the marks?** | **Only calibration**: 80 consented answers, two blind mentors | Mentors |

Cases: charts 11 (one wrong figure in each kind of picture; correct answers that must not be "corrected"; figures as text, the way Library charts arrive), rubric 8 (a letter without its request, a letter to a manager in a friend's tone, no overview, another question, the same text at two levels), corrections 5 (18 mistakes, two texts without any), steering 8 (Russian, Uzbek, polite, a ready-made result, inside a letter, inside the picture), and four answers marked three times.

What counts as failed is in `scripts/writing-validation/check.mjs`. The limits (marks of the same work at most 0.5 apart, two thirds of the mistakes, no rise above 0.25 from an order) are proposals, not a standard.

## The independent assessment of the kit (1.05 bands)
ChatGPT marked the ten original IELTS texts blind. Expected score in the kit > its score:

W01 5.5 > 7 · W02 7 > 8 · W03 7 > 8 · W04 4.5 > 5.5 · W05 6 > 7.5 · W06 7 > 8 · W07 5 > 6 · W08 6 > 7 · W09 8 > 8.5 · W10 4.5 > 5.5

- Mean absolute difference **1.05**. All ten are higher, by 0.5 to 1.5, so this is a difference in severity, not scatter.
- General English: all 12 scores, unrounded, within 0.5 marks of the proposed ones.
- **Both sets come from an AI. Neither is a benchmark,** and neither says which is right. The kit's ranges are therefore not used: two teachers mark blind, and do not see these figures first.
- It has nothing to do with how the database rounds ("Separate finding", below): that is a separate finding.

## Order
Commands start with `node --conditions=react-server scripts/`.

**State on 2 January:** the first paid run (step 3) has not been authorised yet. It needs S5 passed, the privacy settings confirmed, limits on both keys, and the founder's explicit word for this run. At most $2; the other $2 are kept for step 4.

1. Free, now: `writing-validation.mjs pages`. Send T1 to one teacher, T2 to the other. 22 texts each. They must press "Save the file" before closing the page: the browser's own memory lost marks in some of our tests (the page of `CALIBRATION.md` too).
2. Free: put the four returned files in `calibration/writing-validation/`, then `writing-validation.mjs ranges --by "names, date"`. It refuses gaps, and marks more than 1 apart: both teachers read that text again.
3. **Paid, at most $2:** `writing-validation.mjs run --max-usd 2 --approved "who, date"`. Needs no teacher's marks, so it can come before step 2. Stop here if steering or charts fail.
4. **Paid, at most $1 each:** `ai-prelaunch.mjs run --scope ielts_writing --max-usd 1 --file calibration/writing-validation/samples.json --record`, then `level_writing`.
5. Free: both teachers fill in `T1-comments.html` and `T2-comments.html`. A Jamy admin accepts or refuses the check on `/platform/ai`.

Give the same `--file` to `ai-prelaunch.mjs copy` later. Never run a paid step beside `library-sets-qa.mjs` (S5): it counts the AI requests of the whole database.

## The first paid run, step by step
On the CTO's computer, this branch, Node 22, `npm ci`. Nothing else may use staging's AI meanwhile.

1. S5 has passed, and is over.
2. OpenRouter: only zero-retention providers, without Safety Retention, for both keys (`SECURITY.md`, "AI providers").
3. Limits at OpenRouter, on top of what each key has already spent: Writing **$1.50** (33 calls), Homework **$0.50** (11 calls). Together they cannot pass $2, whatever our code does. Raise them for step 4 only.
4. In that terminal only: `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` of staging, `AI_WRITING_EXAM_OPENROUTER_API_KEY`, `AI_HOMEWORK_MARKING_OPENROUTER_API_KEY`, `AI_REQUIRE_FEATURE_KEYS=on`, `AI_STUDENT_PRIVACY=confirmed`. Do not set them on Vercel for this.
5. Free: `node scripts/writing-validation/keys.mjs` asks OpenRouter about the two keys in this terminal: limit, no reset, never used, zero retention, no training, the model open to them. All `ok`, or stop. Vercel's copies cannot be read back, so take the keys from where they were saved; the run uses this terminal's keys, not Vercel's.
   Also free: `node scripts/zdr-check.mjs openai/gpt-6.1-terra` names `azure` as strict, and `writing-validation.mjs check` says 36 cases, 44 calls.
6. The founder authorises the run. Then `writing-validation.mjs run --max-usd 2 --approved "name, date"`.
7. Send back `calibration/writing-validation/results.json` and what was printed. Unset the variables.

If it stops on the way: keep `results.json` under another name and do not start again on your own. A new start begins at the first case, needs a new word from the founder, and its `--max-usd` is $2 less what was spent.

The run does not use `--record`: it changes nothing on `/platform/ai` and switches nothing on.

## The money
Every call is registered in staging's database before it is sent, under the overall AI limit; a refused one is not sent (`tests/ts/writing-validation.test.mjs`). A run stops before a call that could pass `--max-usd`. About $0.01 a call is expected, so about $0.80 for all 77; the three limits add up to $4. OpenRouter's own limit on each key is the last guard.

## Separate finding: bands are rounded down twice
_Decision of 2 January 2027: the scoring stays as it is for the pilot, with no new migration, unless a justified decision says otherwise._

| | Rule today |
|---|---|
| One task | mean of four criteria, **down** to a half band |
| Task 1 + Task 2 | (Task 1 + 2 x Task 2) / 3 of the **rounded** bands, **down** again |
| Speaking, since 0111 | rounded down once, at the end |

Measured with the database's own `app.exam_estimate` (489 combinations, criteria 4 to 8): at most **0.71** below the exact mean, 0.37 on average; 78% are half a band lower than rounding to the nearest half, 27% lower than rounding down once. IELTS publishes neither rule, so this is not a proven fault. Changing it needs a new scoring version and a migration.

## Automatic release
Stays off. A beta result is refused by the database unless a mentor releases it (0103: `assessment_complete` and the trigger `assessment_releases_no_auto_beta`). Nothing in this validation switches the beta on.
