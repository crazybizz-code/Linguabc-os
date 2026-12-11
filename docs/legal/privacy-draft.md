# Jamy Privacy Policy (draft for legal review)

_Draft, 11 Dec 2026. Not published. A lawyer in Tashkent reviews it, together with the question in "Open questions" below, before it goes on the site in Uzbek, Russian and English. Lines marked TO FILL need a fact from the company._

## Who we are
Jamy is software for learning centres, made by TO FILL (company name, legal form MChJ, registration number, address in Tashkent). Contact for privacy questions: TO FILL (email and Telegram).

Each learning centre that uses Jamy decides what information it enters about its staff, students and parents. For that information the centre is responsible to the people concerned, and Jamy handles it on the centre's behalf and only to provide the service.

## What information Jamy holds
- Staff: name, email, phone number, role, the groups they teach, pay rules and payslips if the centre uses payroll.
- Students: name, phone, email, date of birth, branch and groups, notes written by staff, attendance, homework answers (including written answers and recorded spoken answers), test and mock results, coins, and invoices and payments recorded by the centre.
- Parents: name, phone, relationship to the student, and, if they connect the Telegram bot, their Telegram user id and chat id.
- People interested in a course (leads): name, phone, how they heard about the centre, and notes.
- Technical records: sign-in times, and a log of who changed important records (for example payments).

Jamy does not take payments online and does not hold card details.

## Why
To run the centre's daily work: timetables, attendance, homework and marking, mock tests, progress reports, invoices and payment records, payroll, and messages to families. Jamy does not sell the information and does not use it for advertising.

## Who can see it
Inside a centre, each role sees only what its work needs (the table in Settings shows the rules): teachers see their own groups, parents see their own children, students see themselves. Centres never see each other's information. These rules are enforced by the database, not only by the screens.

## Services that process information for Jamy
- Supabase (database and sign-in), servers in Frankfurt, Germany.
- Vercel (the website), servers in Frankfurt, Germany.
- Telegram, for messages to parents who connected the bot.
- An AI service (OpenRouter, or Google Gemini directly) checks students' written answers and recorded spoken answers when a teacher asks for feedback. The answer and the task are sent; the student's name is not.
- Fish Audio produces audio for listening material from text written by Jamy; no personal information is sent to it.
- An email service sends invitations and password resets: TO FILL (provider).

## How long it is kept
While the centre uses Jamy. When a centre leaves, its owner can download a full copy (Settings, Your data), and Jamy deletes the centre's information within 30 days of the centre's request. A centre can delete a student's or parent's record earlier on request.

## Security
All connections are encrypted (HTTPS) and the database is encrypted on disk. Staff can turn on two-step sign-in, which the database enforces. Server errors are reported to Jamy without the contents of the request.

## Children
Many students are under 18. The centre is responsible for having the consent of a parent or guardian before entering a child's information and recordings, as Uzbek law requires.

## Your rights
You can ask to see, correct or delete information about you. Ask your centre first; you can also contact Jamy at the address above, and we will pass the request to the centre or answer it ourselves within 30 days.

## Changes
If this policy changes, centres are told in the app at least 14 days before.

## Open questions for the lawyer
1. Uzbekistan's law on personal data (as we understand it, Law No. ZRU-547 of 2 July 2019 and later amendments) is reported to require that personal data of citizens of Uzbekistan be stored on servers physically in Uzbekistan. Jamy stores it in Frankfurt. Does this apply to Jamy, and if so what must change (hosting in Uzbekistan, registration in the state register of personal data operators, or another route)?
2. Is the centre the "owner" of the data and Jamy the "operator" in the terms of that law, and what must the contract between Jamy and each centre say?
3. What consent wording is needed for children's recordings, and who collects it?
