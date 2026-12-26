# Marking with zero retention: options and a new engine

_**Approved on 26 December 2026 and built as candidates** (`src/lib/assessment/candidates.ts`): what was built, and how it differs from section "The new engine", is in `docs/ASSESSMENT-ENGINE.md`, "One engine in parts". The text below is the proposal: no model was changed, no paid call made, nothing deployed. `AI_STUDENT_PRIVACY` stays empty. OpenRouter facts were read from its public list that day (`scripts/zdr-check.mjs` repeats the check, free). Facts marked † come from search extracts of the provider's own pages, which cannot be opened from here: read the page before signing anything._

## What is true
1. **Our marking model has no strict route.** `google/gemini-3.7-flash` is on OpenRouter's list three times, all with Safety Retention. Google asks for that on Vertex since 18 October 2026 and may keep flagged prompts for up to 90 days. No other Gemini model that could mark is strict either (49 routes, all Safety Retention).
2. **It retires anyway: 28 January 2027** on Google Cloud† and in OpenRouter's list. Google's other API answers requests for 3.7 with 3.8 since 8 October†, so through that route the pinned model is no longer the pinned model.
3. **Our request would not reach the Vertex route even if Safety Retention were allowed.** It sends `temperature` and demands support for everything it sends; Vertex does not list it for this model. The new engine must send what its own provider lists: Azure lists neither `temperature` nor `max_tokens` (it has `max_completion_tokens`), Voxtral no `reasoning`.
4. **Drafts are stopped too.** With zero retention on for the whole workspace, homework drafting and file extraction, which use the same model, find no provider.

"Strict" is OpenRouter's word for no routine storage. One exception holds everywhere, strict or not: content flagged as child sexual abuse material may be kept and reported (OpenRouter since 27 October; Bedrock too†). The privacy policy must say so.

## Speaking: strict models that take the recording
A listed input type is the model's. **Whether a given host really accepts audio, and in our formats (WebM, M4A), is not in the list and needs a call.**

| Model | Strict hosts | Price per million (in / out) | 2-minute answer | For and against |
|---|---|---|---|---|
| `mistralai/voxtral-small-24b-2507` | Mistral (`mistral/zdr`), France | $0.10 / $0.30, audio $0.0001 a second | $0.012 | An audio model from the maker's own host. Small, from July 2025, no reasoning; Bedrock ends it on 30 March 2027† |
| `xiaomi/mimo-v2.6-pro` | DeepInfra, Inworld (US), PrimaLabs | $0.37–0.39 / $0.74–0.78 (PrimaLabs $2.64 / $5.28) | about $0.003 | Large, open weights, several hosts. Never Xiaomi's own host: it is not strict |
| `meta/muse-spark-open` | Together, Fireworks, Modal, Baseten | $1.25 / $4.25 | about $0.013 | Most hosts, but made for coding |
| `thinkingmachines/inkling` | Modal | $1.20 / $5.00 | about $0.014 | One host, no strict output format |
| **Azure Speech, pronunciation assessment** (direct, not a language model) | Microsoft | about $1 an hour, $0.30 more for prosody† | about $0.043 | Built for this: accuracy, fluency and prosody from the sound. "Does not retain or store the data"†, without an application. Prosody for US English only†; measures nearness to native speech, which is not the IELTS criterion; needs a new supplier, audio conversion and its streaming interface over 30 seconds† |

Not strict on the list: every Gemini, `openai/gpt-audio` (retires 20 January 2027), `openai/gpt-6.3-astra`, `qwen/qwen3.8-omni-flash`. `perceptron-mk1.5` is strict but made for robots.

Audio tokens for MiMo, Muse and Inkling are assumed at 32 a second; the real rate is not published in the list.

## Writing and homework: strict text models
Cost of an essay with 2,100 tokens in and 1,500 out, reasoning included. (Real average on staging with Gemini: 2,073 in, 453 out, $0.0033.)

| Model | Strict host | Price per million (in / out) | An essay | Fits today's price ceiling ($2 / $7) |
|---|---|---|---|---|
| `openai/gpt-6.1-sol` | Azure | $2 / $10 | $0.019 | no |
| `anthropic/claude-sonnet-5.6` | Google Vertex; Bedrock without strict output format | $2 / $10 | $0.019 | no |
| `openai/gpt-6.1-terra` | Azure | $1 / $5 | $0.010 | yes |
| `openai/gpt-5.4-mini` | Azure | $0.75 / $4.50 | $0.008 | yes |
| `mistralai/mistral-large-4-0` | Mistral | $0.70 / $2.10 | $0.005 | yes, and needs no change to our request |

**No published study shows which marks IELTS best.** One 2026 paper† found GPT-5.1 closer to human raters (kappa 0.80) than Claude Sonnet 4.6 (0.65), on older models. Only our own calibration can decide.

## Going to a provider directly
| Provider | Strict possible? |
|---|---|
| Google Cloud | A **Master Agreement** exempts from abuse logging by default; ordinary online terms do not†. Some advanced models may stay excluded†. With such an agreement, OpenRouter can use our own Google key as strict. Slow for a small company, and it would buy a model that retires in a month: only worth it for its successor |
| Gemini API (AI Studio) | Not as things are: 55 days of logs†. Google sends customers who need a guarantee to Google Cloud† |
| OpenAI | Only after approval through sales†. Chat completions qualify with limits; audio input is not confirmed† |
| Azure OpenAI | Needs an exception meant for managed customers; ordinary subscriptions report refusals†. Through OpenRouter, Azure is already strict |
| **Azure Speech** | **Yes, by default, on pay as you go†.** Uzbekistan is on Microsoft's list of countries, with Visa and Mastercard† |
| Mistral | On request, paid plan, at Mistral's discretion; not for preview models†. Through OpenRouter it is already strict |
| Amazon Bedrock | Yes for many text models: a setting per region†. OpenAI models need approval and a support plan†. Its Voxtral takes text only† |
| Anthropic | Per organisation, through its account team. Takes no recordings |

## Recommendation
**Mark writing first, speaking second, as two engines.** One model for both, as today, is not available at good quality with strict retention.

- **Writing and homework:** calibrate `gpt-6.1-sol`, `claude-sonnet-5.6` and `gpt-6.1-terra`, and take the one closest to the mentors. Price decides only between equals.
- **Speaking:** the recording goes to an audio specialist for the transcript and the sound; the winning text model judges Fluency, Lexical Resource and Grammar from the transcript with its pauses. Pronunciation comes only from the sound, never from the transcript, as the rubric says. Calibrate **Azure Speech** against **Voxtral** and **MiMo-V2.6-Pro** marking the recording in one call.
- **Until speaking passes:** students record as now and **the mentor marks**. The product stays whole, only without the AI's draft.
- **Drafting** needs a model too: try `mistral-large-4-0` through `AI_GENERATION_MODEL` first. For PDF extraction it does not take files; `gpt-6.1-terra` does.

## The new engine
Old releases and their results stay as they are.

1. **Releases** `assess-2027-01.w1` (writing) and `assess-2027-01.s1` (speaking), status `uncalibrated`. Rubrics 1.1.0 and scoring 1.0.0 stay, so only the model changes.
2. **A release pins** the model, **the allowed hosts** (`provider.only`, no other fallback), and the request's shape. Today only the model is pinned.
3. **Privacy checked by the machine.** Before a batch the worker reads the public list (cached for an hour): unless every pinned host is there with `safety_retention: false`, or if the list cannot be read, marking waits. This comes on top of `AI_STUDENT_PRIVACY`, not in its place. For Azure Speech the check is the contract and a yearly review.
4. **Database, one new migration after 0090:** the two engines, chosen per answer type; jobs waiting for the old engine move to the new one, finished ones do not. A price ceiling per engine, because $10 a million is above today's reservation. Azure Speech calls are registered in the same ledger, priced by the second, inside the overall limit.
5. **Unchanged:** the mentor approves every result, "estimated band" on every screen, automatic release off for every centre, injection checks, length limits.

## Calibration
_`docs/CALIBRATION.md` has the final protocol and commands; it replaces the numbers here._

The gates, two blind mentors and consent stay as in `docs/CALIBRATION.md`.

| Step | What | Cost, about |
|---|---|---|
| 1. Does it work | An adult colleague's recordings (WebM, M4A) and invented essays to each candidate; the serving host read back from OpenRouter's Activity | under $0.50 |
| 2. Choose | 30 written answers (development set) to 3 models; 20 recordings to 3 candidates | $1.50 and $1.50 |
| 3. Traps | The 9 probes on each finalist, and spoken ones | $0.50 |
| 4. Gate | The winner only, once: 50 written, 30 spoken (holdout set) | $1 and $2 |
| **All** | | **about $7**, of which up to $2 at Azure |

For speaking, add: Uzbek and Russian accents that are easy to understand must not score below an equal native-like speaker (IELTS judges intelligibility), and the same recording marked three times stays within half a band.

**The $12 workspace budget covers this once**, with $5 left for tests. The founder set the key limits: speaking $5, writing $3, homework marking $1, drafting $1, extraction $1.

What it waits for: 80 anonymised written answers, 50 recordings, two mentors' marks. **The work, not the money, decides the date.** With 28 January fixed, writing is realistic for launch as mentor-approved drafts; speaking may follow.

## Sources
OpenRouter: [zero retention list](https://openrouter.ai/api/v1/endpoints/zdr), [data policy tiers](https://openrouter.ai/docs/guides/features/zdr), [providers' policies](https://openrouter.ai/docs/guides/privacy/provider-logging).
Google: [abuse monitoring](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/abuse-monitoring), [zero retention](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/zero-data-retention), [Gemini 3.7 Flash](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-7-flash), [Gemini API deprecations](https://ai.google.dev/gemini-api/docs/deprecations), [Gemini API logging](https://ai.google.dev/gemini-api/docs/usage-policies).
Microsoft: [speech data and privacy](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/speech-to-text/data-privacy-security), [pronunciation assessment](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-pronunciation-assessment), [its limits](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/pronunciation-assessment/transparency-note-pronunciation-assessment), [prices](https://azure.microsoft.com/en-us/pricing/details/speech/) (the figures above come from third parties: the page's own did not load).
Others: [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data), [Mistral zero retention](https://docs.mistral.ai/admin/monitor-comply/zero-data-retention), [Amazon Bedrock retention](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), [Bedrock Voxtral](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-mistral-ai-voxtral-small-24b-2507.html), [Anthropic retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [essay marking study](https://aclanthology.org/2026.aimecon-main.31.pdf).
Hosts' privacy policies: [Mistral](https://mistral.ai/terms/#privacy-policy), [DeepInfra](https://deepinfra.com/privacy), [Inworld](https://inworld.ai/privacy), [Together](https://www.together.ai/privacy), [Fireworks](https://fireworks.ai/privacy-policy), [Modal](https://modal.com/legal/privacy-policy), [Azure](https://www.microsoft.com/licensing/terms/product/PrivacyandSecurityTerms/MCA), [Google Cloud](https://cloud.google.com/terms/cloud-privacy-notice), [Amazon](https://aws.amazon.com/privacy).
