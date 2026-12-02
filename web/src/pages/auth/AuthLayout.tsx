import { useEffect, type ReactNode } from "react";
import { APP_NAME } from "@life-tracker/shared";
import { documentTitle } from "../Page";

/**
 * The frame for the pages a signed-out person sees (the login page and the "no access" page). No navigation, no data, and no call to
 * the API: nothing here can say anything about what the app holds (SET-07, SET-10). `title` is the browser tab title.
 */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = documentTitle(title);
  }, [title]);
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 bg-bg p-5 text-ink">
      <p className="text-sm font-bold text-gtext">{APP_NAME}</p>
      <div className="rounded-2xl border border-line bg-card p-6">{children}</div>
    </main>
  );
}

/** A link that looks like the app's primary button. It is a link because it takes the whole page to Google and back. */
export const buttonLink = "inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-g700 px-4 py-3 font-bold text-white";
export const SIGN_IN_PATH = "/api/auth/google/start";
export const MICROSOFT_SIGN_IN_PATH = "/api/auth/microsoft/start";
/** A link that looks like the app's secondary button: the second way in (SET-11). */
export const secondaryLink = "inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-3 font-bold text-ink";
