import { Link, useSearchParams } from "react-router";
import { AuthLayout, MICROSOFT_SIGN_IN_PATH, SIGN_IN_PATH, buttonLink, secondaryLink } from "./AuthLayout";

/**
 * The login page (SET-07, SET-11, AC-SET-10.2): two ways in, "Sign in with Google" and "Sign in with Microsoft" (personal accounts), and a link back to the homepage. `?unavailable=1` is where the sign-in routes send a person when
 * Google, or the Worker's sign-in settings, could not be reached (OPS-14): it says so, in plain words. Nothing here calls the API.
 */
export function LoginPage() {
  const [params] = useSearchParams();
  const unavailable = params.get("unavailable") === "1";
  return (
    <AuthLayout title="Sign in">
      <h1 className="text-2xl font-bold">Sign in to your account</h1>
      {unavailable && (
        <p role="alert" className="mt-4 rounded-xl border border-ink bg-sunk px-4 py-3 text-sm">
          Sign-in is not available right now. Try again in a few minutes.
        </p>
      )}
      <a href={SIGN_IN_PATH} className={`${buttonLink} mt-6`}>
        Sign in with Google
      </a>
      <a href={MICROSOFT_SIGN_IN_PATH} className={`${secondaryLink} mt-3`}>
        Sign in with Microsoft
      </a>
      <p className="mt-4 text-sm text-muted">Access is by invitation only.</p>
      <p className="mt-4 text-sm">
        <Link to="/" className="font-bold underline">Back to the homepage</Link>
      </p>
    </AuthLayout>
  );
}
