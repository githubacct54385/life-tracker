// Fills the throwaway screenshot database with the synthetic sample data (the same data as staging, OPS-08), so the README screenshots
// show real-looking pages. Run through tsx so it can use the API's own seed code: `pnpm --filter @life-tracker/api exec tsx ../scripts/readme-seed.mjs`.
// It refuses any database that is not on this computer and named with "e2e", because it empties the tables first.
import { seedStaging } from "../api/src/db/seedStaging.ts";
import { buildStagingSeed } from "../api/src/db/stagingSeed.ts";

const connection = process.env.E2E_ADMIN_DATABASE_URL;
if (!connection) {
  console.error("E2E_ADMIN_DATABASE_URL is not set.");
  process.exit(1);
}
const url = new URL(connection);
const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) || !/e2e/i.test(database)) {
  console.error("Refusing to seed: the database must be on this computer and its name must contain 'e2e'.");
  process.exit(1);
}
const counts = await seedStaging(connection, buildStagingSeed(new Date().toISOString().slice(0, 10)), { reset: true });
console.log("Sample data loaded:", Object.entries(counts).map(([table, n]) => `${table} ${n}`).join(", "));
