import { Link } from "react-router";
import { AuthLayout } from "./AuthLayout";

/**
 * The privacy note (SET-09, AC-SET-09.7): what is stored about a person, who can see it, and how it is deleted, in plain words. It is the same
 * text as docs/privacy.md (a test keeps the key sentences in step). It shows no data and makes no call to the API, so a person who has just
 * been signed out can read it too.
 */
export function PrivacyPage() {
  return (
    <AuthLayout title="Privacy">
      <h1 className="text-2xl font-bold">Privacy</h1>
      <p className="mt-3 text-sm text-muted">What Life Tracker stores about a person, who can see it, and how it is deleted. It is a plain description, not legal advice.</p>

      <h2 className="mt-5 text-sm font-bold">What is stored</h2>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-sm">
        <li><strong>Your account:</strong> your email address (the one on your Google or Microsoft account), your role (admin or user), when you were invited, when you joined, and your last sign-in time. This lets you in, and lets an admin see who uses the app.</li>
        <li><strong>Your data:</strong> the weights, workouts, odometer readings, maintenance records and documents, giving entries, grocery list items, homework plans (a plan name, its dates, its tasks and what you tick off each day, with the date you ticked it, kept as a history until you delete the plan) and settings you enter. Your time zone and weight unit are saved to your account, so they follow you to other devices; the theme stays on each device. Workouts imported from Apple Health keep only their start time, type and length: the export file itself is read on your device and never uploaded.</li>
        <li><strong>On this device:</strong> the grocery list as this phone last saw it, and any grocery changes not yet sent, so the list works with no signal. It is deleted when you sign out, finish the trip or clear the list, or delete your data.</li>
        <li><strong>Documents:</strong> files you attach to a car service, kept in private storage.</li>
        <li><strong>A request for access:</strong> if you ask for access from the site, your email, an optional message of up to 200 characters, and when you asked. Only an admin can see it. It is deleted when answered, or after 30 days at most.</li>
        <li><strong>An admin audit log:</strong> which admin did what and when, by user id. It holds no health data and no email.</li>
      </ul>
      <p className="mt-3 text-sm">The app stores no password (Google or Microsoft handles sign-in). Your data never appears in logs or telemetry.</p>

      <h2 className="mt-5 text-sm font-bold">Who can see it</h2>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-sm">
        <li>You see your own data and nobody else&rsquo;s.</li>
        <li>An admin sees the list of people: email, role, status, joined date and last sign-in. An admin cannot open anyone&rsquo;s health, mileage, giving or documents through the app.</li>
        <li>The person who runs the database can in principle read any table with the database admin login, which is used only to apply updates and is kept in secret settings, never in the code.</li>
      </ul>

      <h2 className="mt-5 text-sm font-bold">Deleting your data</h2>
      <ul className="mt-2 grid list-disc gap-2 pl-5 text-sm">
        <li><strong>Yourself:</strong> Settings, &ldquo;Delete my data&rdquo;. You confirm by typing your email. The app deletes all your data and your documents, ends your session and shows a confirmation with the date. In version 1 this is for people who are not admins.</li>
        <li><strong>An admin:</strong> can remove your access (reversible, keeps your data) or delete your data (permanent). An admin cannot do this to their own data or another admin&rsquo;s.</li>
      </ul>

      <h2 className="mt-5 text-sm font-bold">Backups</h2>
      <p className="mt-2 text-sm">The database keeps point-in-time history for a restore window. <strong>Deleted data can remain in those backups until the window passes.</strong> It cannot be reached through the app after deletion.</p>

      <h2 className="mt-5 text-sm font-bold">Questions or a deletion request</h2>
      <p className="mt-2 text-sm">Ask the person who invited you. They can delete your data from the Admin page.</p>

      <Link to="/" className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-3 font-bold text-ink">
        Back to the app
      </Link>
    </AuthLayout>
  );
}
