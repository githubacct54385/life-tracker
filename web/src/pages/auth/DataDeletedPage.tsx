import { Link, useSearchParams } from "react-router";
import { AuthLayout, buttonLink } from "./AuthLayout";

/** "2026-12-02" as "Dec 2, 2026", or undefined for anything else. The date is a day in UTC, so it is written in UTC and never shifted. */
function dayText(value: string | null): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

/**
 * Where a person lands after deleting all their own data (SET-09, AC-SET-09.2). Their session is over, so this is outside the app, like the
 * login page. It shows no data and makes no call to the API: only the day it was done, which comes in the address.
 */
export function DataDeletedPage() {
  const [params] = useSearchParams();
  const day = dayText(params.get("on"));
  return (
    <AuthLayout title="Data deleted">
      <h1 className="text-2xl font-bold">Data deleted</h1>
      <p className="mt-3" role="status">
        {day ? `Your data was deleted on ${day}.` : "Your data was deleted."} This cannot be undone.
      </p>
      <p className="mt-3 text-sm text-muted">
        You are signed out. Deleted data can stay in backups until the restore window ends. <Link to="/privacy" className="font-bold underline">Read the privacy note</Link>.
      </p>
      <Link to="/login" className={`${buttonLink} mt-6`}>
        Go to the login page
      </Link>
    </AuthLayout>
  );
}
