# V1 execution backlog

_Launch target: 4 January 2027 (moved from 2 January). Feature freeze: 30 December. Updated 2026-12-25._
States: DONE (on the integration branch, tests pass) · PART · MISSING · BLOCKED (needs a person).
Nothing here is on production unless it says so.

## State at the start (25 Dec)
- Integration branch: `claude/tender-ptolemy-jdd2en`, fast-forwarded to `claude/optimistic-bardeen-qwe4ae` (`ee72bbb`), which contains the co-founder's `fix/*` branches and all P1, P2, A1 and A2 work. 40 commits ahead of `main`.
- Migrations: `main` ends at 0077; this branch adds 0078-0082. Staging has 0001-0081 (without 0029, 0030, 0033).
- Baseline: `test:ts` 207 pass, SQL suite pass, tsc and eslint clean, build pass.

## Features
| Area | State | Missing |
|---|---|---|
| CRM: leads, students, import, attendance, invoices, payments, debtors, payroll, expenses | DONE | a real ModMe export to test the import (BLOCKED: founder) |
| Homework: library, upload, AI, by hand, marking, review | DONE | |
| Online mocks (reading, listening), practice, progress, coins | DONE | library content: see below |
| Six role panels, one active role per session | DONE | end-to-end check of every panel with the new pages |
| Telegram: parent bot, support bot | DONE | |
| AI cost protection | PART | 0082 on staging; price of spoken answers; Fish |
| AI assessment | PART | Full Writing (Task 1 + Task 2), calibration data (BLOCKED: founder) |
| Speaking Examiner (Parts 1-3) | PART | the timed test, recordings and marking are built (0083). **Missing for V1:** a recorded examiner's voice, and follow-up questions on what the student said: `docs/SPEAKING-EXAMINER-PLAN.md` |
| Public lead link and level test (`/c/<centre>`, 0089) | PART | on local branch `claude/lead-link`: tests pass; the founder checks the 20 questions, then staging |
| Learning materials | MISSING | stream B |
| Live classes (link per lesson) | MISSING | stream B |
| Chat | MISSING | stream C |
| Centre subscription to Jamy | MISSING | stream C |
| Onboarding checklist, demo workspace | MISSING | stream C |
| Tenant-isolation test over every table, load test | MISSING | stream D |

## Migration numbers
| Number | Owner |
|---|---|
| 0083 | A: speaking exam, full writing |
| 0084 | B: learning materials |
| 0085 | B: live classes |
| 0086 | C: chat |
| 0087 | C: subscription, onboarding, demo |
| 0088 | D: hardening |
| 0089 | public lead form and level test |
| 0090 | the overall AI limit, no request paid twice |
| 0091 | Speaking Examiner: recorded voice (planned) |
| 0092 | Speaking Examiner: follow-up questions (planned) |

## Rules for parallel work
- Translations go in `src/i18n/parts/<feature>.ts`, SQL tests in `supabase/tests/4x_*.sql` (picked up by `run.sh`), rollbacks in `supabase/rollback/`.
- Only the coordinator merges, touches staging and edits the shared docs.
