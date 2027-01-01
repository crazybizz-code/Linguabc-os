# Readiness for the GO / NO-GO of 2 January, evening

_Written 1 January 2027. "Local" means a full local Supabase with a pretended AI and made-up people. Nothing here was run on production._

## 1. Three portals and student credentials
| | State |
|---|---|
| Three login pages: Business (owner, administrator), Academic (academic manager, mentor), Learn (student, parent) | **Ready, and on staging.** One account and one set of rights; the wrong portal gives nothing. 23 of 23 local checks |
| A student joins with a phone number and a password they choose, without email | **Ready.** Needs `SUPABASE_SECRET_KEY` in each environment |
| A centre starts a password reset; the link goes to the student's Telegram | **Ready** on staging (C8). Only for students who connected Telegram before they forgot |
| **The system makes a login and a password for a student by itself** | **Not built.** Today: *Invite student* on each student's page, one at a time, about a minute each; the link lasts 14 days |
| Invitations for a whole group at once | **Not built** |

**For the pilot:** the invitation links are enough and safer, because nobody at the centre ever knows a student's password. For 100 students it is nearly two hours of clicking: begin with the first groups.
**If automatic credentials are wanted,** it is new work with new risks: one-time passwords that must be changed at the first sign-in, a printable list that expires, who may see it, children who share a phone. Recommended after the pilot has started; before that, at most "make the links for a whole group".

Open: signed-in checks on real phones (C9); login, join and reset pages outside the portals are in English only; parents and staff without email cannot reset a password.

## 2. AI Writing Examiner
| | State |
|---|---|
| Queue, limits, mentor approval, correction, AI's marks kept beside the mentor's, Task 1 with its picture | **Built; local checks pass.** Not one of them uses a real AI |
| Older release on staging (`assess-2026-12.2`) | Marks nothing now: its model has no zero-retention host, and it retires on 28 January |
| New release (`assess-2027-01.1` bands, `assess-2027-01.2` levels; GPT-6.1 Terra) | Built, **off everywhere** |
| Accuracy | **Unknown.** No dataset, no calibration |

**Not ready to switch on. The pilot can start without it: mentors mark by hand.** To switch it on as a supervised beta, in this order: lawyer and consent; OpenRouter's privacy settings; a teacher confirms the ranges of the 22 samples (not done); the paid check (two runs, at most $2 each, own approval); a person accepts the results; MyFamily's agreement is written down. Calibration: 80 answers marked blind by two mentors.

## 3. AI Speaking Examiner
| | State |
|---|---|
| The test itself: parts 1 to 3, timer, recordings, the author's follow-up questions, marking by a mentor | **Built; local checks pass.** Real phones: open (C9) |
| The examiner's recorded voice | Built; **no real recording made** (about $0.02 a test, own approval). Without it the phone's own voice reads the question |
| AI marks for speaking (Voxtral hears, GPT-6.1 Terra judges) | Built, **off in the database**. No real call was ever made with it |
| AI follow-up questions | Built, **off in the database** |
| Accuracy, also for pronunciation and accents | **Unknown.** 50 recordings with two mentors are needed |

**The speaking test with a mentor's marks can be used in the pilot once C9 passes. AI marks for speaking: not for 4 January.** Missing besides the list above: the recordings of adult colleagues for the paid check.

## Automatic release of AI grades
Off in three places: no centre has it or is allowed it, and the database refuses it for a beta result. `scripts/production-release.sh after` stops if that changes.

## GO needs all of these by the evening of 2 January
| | Who |
|---|---|
| The commit approved and pushed; staging's full backup verified on two computers; 0106–0112 (and 0114, if approved) and the app on staging; the walks pass | Founder, CTO |
| C9 on a real iPhone and a real Android phone, on that version | Founder |
| `production-release.sh check` passes on production; the invoice query decided | CTO, with the founder's approval |
| Production's backup made, verified on two computers, and restored once into an empty Supabase project | CTO |
| Production's settings (`RELEASE-GATES.md`, 17–28), email templates and addresses | Founder, CTO |
| A lawyer has read the privacy policy, terms and consent | Founder |
| The first Library batch read, heard and signed by a person | Academic lead |
| MyFamily's groups, students, prices and January payments are known | Founder |

One "no" is a NO-GO: move the pilot. The Library alone can come later: with no reviewed item the pilot can run on the centre's own homework, without changing the release.
