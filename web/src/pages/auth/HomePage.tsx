import { Link } from "react-router";
import { AuthLayout, buttonLink } from "./AuthLayout";

const secondary = "inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-3 font-bold text-ink";

/**
 * The public homepage (SET-10, AC-SET-10.1), at the main address for someone who is not signed in. It says what the app is and offers the
 * demo, sign-in and a request for access. It shows no data and hints at none: nothing here comes from the API. The demo and request page are
 * plain links, not router links, because each loads in its own way (the demo is a separate app, and the request page has its own security policy).
 */
export function HomePage() {
  return (
    <AuthLayout title="Life Tracker">
      <h1 className="text-2xl font-bold">Life Tracker</h1>
      <p className="mt-3">A private place to keep track of your car, your giving, your groceries and your homework.</p>
      <p className="mt-3 text-sm text-muted">Each person has their own data. Access is by invitation.</p>
      <div className="mt-6 grid gap-3">
        <a href="/demo" className={buttonLink}>
          Try the demo
        </a>
        <Link to="/login" className={secondary}>
          Sign in
        </Link>
        <a href="/request-access" className={secondary}>
          Request access
        </a>
      </div>
    </AuthLayout>
  );
}
