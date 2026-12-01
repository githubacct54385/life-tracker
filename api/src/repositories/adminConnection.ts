// For command-line tools that run on a developer machine with the ADMIN connection (never in the Worker): points the pool at the admin
// database for the length of one job, then closes it. It refuses any database that is not named lt_staging, the same guard as the
// sample-data script, so a mix-up of two connection strings stops here. It sits in repositories/ because only repositories may use db/.
import { closePool, useConnection } from "../db/connection.js";
import { SeedRefusal, assertStagingDatabase } from "../db/stagingGuard.js";

export { SeedRefusal };

export async function withStagingAdminConnection<T>(connection: string, run: () => Promise<T>): Promise<T> {
  assertStagingDatabase(connection);
  await useConnection(connection);
  try {
    return await run();
  } finally {
    await closePool();
  }
}
