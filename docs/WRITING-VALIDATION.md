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

## Order
Commands start with `node --conditions=react-server scripts/`.

1. Free, now: `writing-validation.mjs pages`. Send T1 to one teacher, T2 to the other. 22 texts each. They must press "Save the file" before closing the page: the browser's own memory lost marks in some of our tests (the page of `CALIBRATION.md` too).
2. Free: put the four returned files in `calibration/writing-validation/`, then `writing-validation.mjs ranges --by "names, date"`. It refuses gaps, and marks more than 1 apart: both teachers read that text again.
3. **Paid, at most $2:** `writing-validation.mjs run --max-usd 2 --approved "who, date"`. Needs no teacher's marks, so it can come before step 2. Stop here if steering or charts fail.
4. **Paid, at most $1 each:** `ai-prelaunch.mjs run --scope ielts_writing --max-usd 1 --file calibration/writing-validation/samples.json --record`, then `level_writing`.
5. Free: both teachers fill in `T1-comments.html` and `T2-comments.html`. A Jamy admin accepts or refuses the check on `/platform/ai`.

Give the same `--file` to `ai-prelaunch.mjs copy` later. Never run a paid step beside `library-sets-qa.mjs` (S5): it counts the AI requests of the whole database.

## The money
Every call is registered in staging's database before it is sent, under the overall AI limit; a refused one is not sent (`tests/ts/writing-validation.test.mjs`). A run stops before a call that could pass `--max-usd`. About $0.01 a call is expected, so about $0.80 for all 77; the three limits add up to $4. OpenRouter's own limit on each key is the last guard.

## Bands: how they are rounded
| | Rule today |
|---|---|
| One task | mean of four criteria, **down** to a half band |
| Task 1 + Task 2 | (Task 1 + 2 x Task 2) / 3 of the **rounded** bands, **down** again |
| Speaking, since 0111 | rounded down once, at the end |

Measured with the database's own `app.exam_estimate` (489 combinations, criteria 4 to 8): at most **0.71** below the exact mean, 0.37 on average; 78% are half a band lower than rounding to the nearest half, 27% lower than rounding down once. IELTS publishes neither rule, so this is a decision, not a proven fault. Changing it needs a new scoring version and a migration.

## Automatic release
Stays off. A beta result is refused by the database unless a mentor releases it (0103: `assessment_complete` and the trigger `assessment_releases_no_auto_beta`). Nothing in this validation switches the beta on.
