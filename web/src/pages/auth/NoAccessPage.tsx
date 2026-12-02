import { AuthLayout, SIGN_IN_PATH, buttonLink } from "./AuthLayout";

/**
 * Where a Google sign-in ends when it is refused (SET-07, AC-SET-07.2). It is the same page for every reason (an address with no invitation,
 * an expired invitation, a person whose access was removed, a failed check), so it never says whether an address has an account.
 * It shows no data and makes no call to the API.
 */
export function NoAccessPage() {
  return (
    <AuthLayout title="No access">
      <h1 className="text-2xl font-bold">No access</h1>
      <p className="mt-3">This Google account does not have access to Life Tracker.</p>
      <p className="mt-3 text-sm text-muted">Access is by invitation. If you were invited, check that you signed in with the address you were invited with.</p>
      <a href={SIGN_IN_PATH} className={`${buttonLink} mt-6`}>
        Try another account
      </a>
      <p className="mt-4 text-center text-sm">
        {/* A plain link, not a router link: the request page loads Cloudflare's bot check, which its own security policy allows only on a fresh page load. */}
        <a href="/request-access" className="font-bold underline">Request access</a>
      </p>
    </AuthLayout>
  );
}
