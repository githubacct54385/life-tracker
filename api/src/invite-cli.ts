// Run with `pnpm invite:create <email> [days]`. Uses DATABASE_ADMIN_URL (the admin role). Makes (or renews) an invitation so that a Google
// account can sign in on STAGING before the Admin page exists (SET-07, SET-08). It refuses any database that is not named lt_staging
// (repositories/adminConnection.ts). Not part of the deployed API.
// It prints fixed messages only: never the connection address, and not the email (an invitation is not echoed into a terminal log).
import { SeedRefusal, withStagingAdminConnection } from "./repositories/adminConnection.js";
import { signInService } from "./services/signInService.js";

const connection = process.env.DATABASE_ADMIN_URL;
const [email, days] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!connection) {
  console.error("DATABASE_ADMIN_URL is not set.");
  process.exit(1);
}
if (!email) {
  console.error("Usage: pnpm invite:create <google-email> [days]");
  process.exit(1);
}

try {
  await withStagingAdminConnection(connection, () => signInService.invite(email, days === undefined ? undefined : Number(days)));
  console.log("The invitation is ready. That Google account can sign in on staging until it expires.");
} catch (error) {
  // Our own refusals and the service's checks have plain text. Anything else gets the database's error code, never its message,
  // because a connection error can repeat part of the address.
  const code = error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : undefined;
  if (error instanceof SeedRefusal || (error instanceof Error && code === undefined)) console.error((error as Error).message);
  else console.error(`The invitation could not be saved${code ? ` (${code})` : ""}. Nothing was changed.`);
  process.exitCode = 1;
}
