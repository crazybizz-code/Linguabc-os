# Signed-in assessment E2E (local only)

`tests/e2e/assessment-qa.mjs` drives the real pages in Chromium as seven people: a Jamy admin, owner, admin, academic manager, mentor, student (phone) and parent (phone). It goes from centre sign-up to a released, overridden AI mark. It runs against a **local** full Supabase stack and `next dev` with a fake AI. It refuses any non-local URL, and never touches production.

What it proves:
- the whole flow works in the real UI;
- processing is done by **pg_cron → pg_net → `/api/assessments/dispatch`**, with the head start switched off;
- the review policy, overrides, live student page, notifications, coins, usage and tenant isolation behave as designed.

What it does **not** prove is assessment quality: the fake AI returns fixed bands. See `docs/CALIBRATION.md` for that.

## Setup (once)
Needs Docker, Node 22, `psql`, and the Playwright Chromium that `npm ci` provides.

```bash
tests/e2e/local-stack.sh up
```
This creates `/tmp/jamy-e2e` (set `WORK` to choose another folder) with:
- a Supabase CLI project, `site_url` set to http://localhost:3100;
- every migration, plus a local-only one that creates pg_cron and pg_net;
- the local seed.

It then starts the stack, creates the two Vault secrets for dispatch, makes pg_cron reload its jobs, and writes `env.e2e`, which contains local keys only.

In two more terminals:

```bash
node tests/e2e/fake-ai.mjs 54399
```
```bash
set -a; . /tmp/jamy-e2e/env.e2e; set +a; npx next dev -H 0.0.0.0 -p 3100
```
The app must listen on 0.0.0.0, because the database container calls it at `host.docker.internal:3100`.

## Run
```bash
tests/e2e/local-stack.sh reset
```
```bash
QA_OUT=/tmp/jamy-e2e/out node --no-warnings tests/e2e/assessment-qa.mjs
```
Run a reset before each run: the script registers fixed QA emails. The run takes about 4 minutes, since cron runs once a minute. Each step saves a screenshot to `QA_OUT`, and `results.json` holds the step list.

`ASSESSMENT_HEAD_START=off` in `env.e2e` stops the app from processing a job right after a hand-in. That way every job in the run is processed by cron. In production this is left unset, so results usually arrive within seconds.

**The speaking test** has its own walk, run after the one above with the same people: `tests/e2e/speaking-qa.mjs` (about 80 seconds, Chromium's fake microphone, a fake voice). The author writes a test with follow-ups, it is approved, the examiner is recorded once, a student takes it with recordings and the author's follow-ups, no AI marks it, the mentor marks by the criteria, the student sees the band; then the same with AI follow-ups switched on.

## Steps (2026-12-15 run after role separation P1: 36/36 passed)
| Role | Step | Notes |
|---|---|---|
| owner | registers the centre; adds a branch and a course; invites the admin, the academic manager and the mentor | |
| admin, academic manager, mentor | join with their invites | |
| admin | creates a group with the mentor; adds the student with a parent and enrols them; issues both login invites | |
| student, parent | join on phones | |
| jamy | *setup:* makes the owner a Jamy admin | local SQL; the only direct write besides the job checks |
| jamy | a centre with no plan: Settings say so | |
| jamy | creates plan "QA Pilot" (50 / 500 / $5) and assigns it | |
| owner | Settings show AI checking on, mentor approval, and the plan | |
| mentor | uploads a worksheet (1 multiple-choice question, 2 essays), extracts it, saves it | the AI draft also uses the fake |
| admin, owner | see the assignment waiting, with no Approve button (role separation P1) | |
| academic manager | approves the assignment | |
| mentor | assigns it to the group | |
| student | does the homework and submits; sees "This page updates by itself…" | |
| student | no score is shown while the AI checks | |
| system | pg_cron and pg_net dispatch the job, and the worker assesses it | completed 29 s after submit; 1 call answered 200 |
| student | still no result before the mentor approves | |
| mentor | the review dialog shows "AI bahosi · band 5.5 · 66%", the criteria per essay, and the "too short" flag | UI in Uzbek |
| system | the mentor clicks "Ask AI again"; cron runs the new job | new version after 55 s; calls answered 200 went from 1 to 2 |
| mentor | overrides to 80% with feedback | release kind `override:80.00`; AI final was 65.61 |
| student | the page left open updates by itself to 80% with the feedback | LiveStatus polling |
| parent | gets the notification and sees 80% | |
| system | one notification per person; coins at most once | |
| owner | Settings show this month's AI spend | 4 calls, $0.0048 (fake prices), status `provider` |
| owner | a second centre's owner sees nothing: no page content, and 0:0:0 assessment rows through RLS | |

## Stop
```bash
tests/e2e/local-stack.sh down
```
Then stop the fake AI and `next dev` with Ctrl-C.

## Role separation walkthrough
Right after `assessment-qa.mjs`, on the same database:

```bash
QA_ENV=/tmp/jamy-e2e/env.e2e node --no-warnings tests/e2e/roles-qa.mjs
```
It signs in as every role, checks landings, menus, refused pages, the owner's own roles with the switcher, and the platform area, and writes the screenshots to `docs/p1-screens/`. See `docs/ROLE-SEPARATION.md`.
