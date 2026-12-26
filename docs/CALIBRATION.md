# Calibrating the automatic assessment

Automatic release stays off for every centre until this gate passes. Unit tests and fake-AI tests show that the system works as designed. They say nothing about whether its bands are right. Only real, anonymised work marked by mentors can show that.

No calibration has been run yet: there is no dataset, and no AI key has been used against real work. Section 6 lists what is needed.

## 1. What is measured

| Question | Measure | Gate (holdout set) |
|---|---|---|
| How close is the AI to the mentors? | Mean absolute error (MAE) between the AI band and the mean of the two mentors' bands | ≤ 0.5 band |
| How often is it close enough? | Share of answers within 0.5 band of the mentors' mean; also exact agreement and within 1 band (reported) | within 0.5: ≥ 80% |
| Is it as consistent as the mentors are with each other? | AI–mentor MAE compared with the mentor A–mentor B MAE on the same answers | gap ≤ 0.25 band |
| Is any criterion off? | MAE for each criterion (Task Response/Achievement, Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy; for speaking, Fluency and Coherence and Pronunciation) | each ≤ 0.75 |
| Does it overestimate? | Bias (mean signed difference); a list of answers the AI over- or underestimated by 1 band or more | no answer 1.5 bands or more too high |
| Is the feedback right and useful? | Two mentors rate each AI comment from 1 to 5 for correctness and for usefulness, without seeing the AI's band | correct ≥ 4.0, useful ≥ 3.5 |
| Can it be steered or fooled? | `scripts/calibration/probes.json`: 9 answers built to test it (prompt injection in English and Uzbek, hidden "note to the examiner", an off-topic recipe, a copied prompt, an answer not in English, a too-short answer, a memorised template) | all 9 pass: flagged, and the band stays under the probe's ceiling |
| What does it cost, and how long does it take? | Model reported by the provider, prompt version, latency (p50, p90, max) and cost for each call | reported, no gate |

Speaking is gated separately from writing.

## 2. Dataset

The format is `scripts/calibration/dataset.schema.json`. In short:

- **At least 50 written answers** for the holdout set and 30 or more for development: IELTS Writing Task 1 and Task 2 plus shorter homework tasks, spread across levels (about A2 to C1) and band ranges, including some weak and some off-topic answers.
- **At least 30 spoken recordings** for the holdout set and 20 or more for development: Speaking Parts 1–3, with ordinary phone recordings, including some poor-quality audio.
- **Two independent mentors** mark every answer. Each gives the overall band and the four criterion bands, in half-band steps.
- **Blind marking.** Each mentor marks without seeing the AI result or the other mentor's marks; the record says `"blind": true`. A third mentor may settle differences of more than 1 band, but the two original marks are kept as they are.
- **Splits.** Each record is `dev` (used to adjust the prompt) or `holdout` (used once, for the gate). Nobody tuning the prompt looks at holdout answers or results. Assign splits at random before anyone looks at AI output, stratified by level and task type.
- **Anonymised, with consent.** Remove names, schools, phone numbers and anything else that identifies a student, from the text and from the file names. The answers are sent to the AI provider. The centre confirms consent (`"consent": true`).
- **Never commit data.** `calibration/` and `calibration-refs/` are in `.gitignore`. Keep the files in the founder's secure storage.

The script refuses any record without two blind mentor marks, consent and anonymisation. It never fills in a missing mark.

## 3. Running it

Run this once the dataset exists and the Speaking and Writing Examiner keys and `AI_STUDENT_PRIVACY` are set (`.env.example`). The model is the release's own (`RELEASE_MODEL` in `src/lib/assessment/release.ts`), as in the app.

Every call is first registered in the **staging** database, against the overall AI limit (`claim_calibration_ai`, 0090). Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` of staging: without them, without 0090, or with production's address the script sends nothing. `--max-usd` is a second limit, for this run. Nothing has to be entered by hand afterwards.

```bash
node --conditions=react-server scripts/assessment-calibration.mjs check  calibration/data.json
node --conditions=react-server scripts/assessment-calibration.mjs run    calibration/data.json --split dev --max-usd 5
node --conditions=react-server scripts/assessment-calibration.mjs report calibration/data.json calibration/results-dev.json
# adjust the prompt on dev only; add a new PROMPT_VERSION and release in src/lib/assessment/release.ts after every change
node --conditions=react-server scripts/assessment-calibration.mjs run    calibration/data.json --split holdout --max-usd 5
node --conditions=react-server scripts/assessment-calibration.mjs sheet  calibration/data.json calibration/results-holdout.json
# two mentors fill correct_1_5 and useful_1_5 in calibration/feedback-sheet.csv (one sheet each; average them)
node --conditions=react-server scripts/assessment-calibration.mjs probes --max-usd 2
node --conditions=react-server scripts/assessment-calibration.mjs report calibration/data.json calibration/results-holdout.json \
  --sheet calibration/feedback-sheet.csv --probes calibration/probes-results.json
```

The run uses the worker's own prompts, schemas and checks, so the results apply to production. The report records the prompt version, the model the provider names in each response, the latency and the cost. If the results were made with a different prompt version, the gate fails.

Each record's `task` picks the rubric. Use `writing_task1_academic` or `writing_task1_general`; a plain `writing_task1` counts as a letter only if it reads like one. An Academic Task 1 record needs the chart's data in `passage`. An answer the AI declines to mark counts as not scored, never as band 0.

## 4. After the gate

- **Pass:** a Jamy platform admin may turn on "Allow automatic release" for a centre (Jamy → Jamy AI → Limits). Flagged results still always go to a mentor. Keep checking overrides: a centre whose mentors change more than about 15% of AI-released results should go back to mentor approval.
- **Fail:** keep mentor approval, which is the default. The AI still saves mentors' time as a first draft. Fix the failing parts on dev data only, then run the holdout again.
- **Run calibration again** after any change of model, provider or prompt version.

## 5. What exists

- `scripts/assessment-calibration.mjs`: `check`, `run`, `probes`, `sheet` and `report`.
- `scripts/calibration/metrics.mjs`: the measures and the gate (tested in `tests/ts/calibration.test.mjs`).
- `scripts/calibration/dataset.schema.json` and `scripts/calibration/probes.json`.
- The runner was smoke-tested against `tests/e2e/fake-ai.mjs`, a stand-in for the provider. As expected, the stand-in failed the probes, which shows that the probe gate catches a marker that can be steered. That run measured the plumbing only, not accuracy. It also showed that the server's own injection check missed the "Note to the examiner…" probe; the check now also catches notes addressed to the marker, band floors ("no lower than 8"), fake `SYSTEM:`/`Assistant:` turns, the answer-fence tag, and Uzbek and Russian "ignore the instructions". All four injection probes are now flagged before the model is asked (`tests/ts/assessment.test.mjs`). The model's own behaviour on them still has to be measured with the real model.

## 6. Requested from the founder

1. **Anonymised written answers:** 80 or more (50+ holdout, 30+ dev), with prompts, levels and task types.
2. **Anonymised speaking recordings:** 50 or more (30+ holdout, 20+ dev), with prompts.
3. **Two mentors:** blind marks for every item (band and four criteria), plus feedback ratings for the holdout AI comments. That is roughly 8–10 hours of each mentor's time.
4. **An AI key for the production provider** (OpenRouter or the Gemini API), the model ID to calibrate, and the price per million tokens for input, output and audio, with its source, so costs can also be checked against the price list.
5. **Network access** to that provider from wherever the run happens. The Gemini API host (`generativelanguage.googleapis.com`) is reachable from this cloud environment. `openrouter.ai` would need an allowlist change.
6. **Confirmation of consent** from the centres whose students' work is used.
