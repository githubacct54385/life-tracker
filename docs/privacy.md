# Privacy note

What Life Tracker stores about a person, who can see it, and how it is deleted. It is a plain description, not legal advice. It applies once per-person data ships (ADR-0026). Until then there is one person, the owner.

## What is stored

| About | What | Why |
|---|---|---|
| Your account | Your email address (the one on your Google or Microsoft account), your role (admin or user), when you were invited, when you joined, your last sign-in time | To let you in, and so an admin can see who uses the app |
| Your data | The odometer readings, maintenance records and documents, giving entries, grocery list items, passes (a pass name, a nickname and tier for each person on it, the prices and card-charge dates you type in, the days you went and any extras such as parking; nothing is read from a bank), homework plans (a plan name, its dates, its tasks and what you tick off each day, with the date you ticked it, kept as a history until you delete the plan) and settings you enter. Your time zone and your choice of menu items are saved to your account, so they follow you to other devices; the theme stays on each device | The app's purpose |
| On this device | The grocery list, as this phone last saw it, and any grocery changes not yet sent, so the list works with no signal. Nothing else is kept on the device. Deleted when you sign out, finish the trip or clear the list, or delete your data | ADR-0027 |
| Documents | Files you attach to a car service, kept in private storage | ADR-0024 |
| A request for access | The email and optional message (up to 200 characters) you send, until the owner answers or 30 days pass | So the owner can decide |
| A request for access | If you ask for access from the site: your email and an optional message of up to 200 characters, and when you asked. Only the owner and other admins can see it | So the owner can approve or decline. It is deleted when answered, or after 30 days at most |
| An admin audit log | Which admin did what and when, by user id. It holds no health data and no email | To see who changed access |

The app stores no password (Google or Microsoft handles sign-in) and no raw uploaded spreadsheets (AGENTS.md, hard rule 5). Your data never appears in logs or telemetry (hard rule 6).

## Who can see it

- **You** see your own data and nobody else's.
- **An admin** sees the list of people: email, role, status, joined date and last sign-in. An admin cannot open anyone's mileage, giving or documents through the app.
- **The person who runs the database** can in principle read any table with the database admin login. That login is used only to apply migrations and is held in GitHub and Cloudflare secrets, never in the repository.
- Nothing is shared with other services except what sign-in and hosting need (Google or Microsoft for sign-in; Cloudflare and Neon for hosting and the database; Resend for a notice emailed to the owner, which holds no message text).

## Deleting your data

- **Yourself:** Settings, "Delete my data" (SET-09). You confirm by typing your email. The app deletes all your rows and your documents, ends your session and shows a confirmation with the date. In version 1 this is for people who are not admins. The same note is in the app at `/privacy`, and a test keeps its key sentences in step with this file.
- **An admin:** can remove your access (reversible, keeps your data) or delete your data (permanent). The admin types your email to confirm. Everything goes: your rows, your documents in storage, any invitation that was sent to your address, and your account. The audit log keeps a line that a deletion happened, by user id only, with no pointer back to you. An admin cannot do this to their own data or another admin's.
- **Request for access:** a declined or unanswered request is deleted (after 30 days at most).

## Backups

Neon keeps point-in-time history for a restore window (the length depends on the plan, see [docs/backup-and-restore.md](backup-and-restore.md)). **Deleted data can remain in those backups until the window passes.** It cannot be reached through the app after deletion.

## Questions or a deletion request

Ask the person who invited you. They can delete your data from the Admin page.
