// Erasing one person's data (SET-08, SET-09, ADR-0026): the one routine both the admin's "Delete data" and the person's own "Delete my data"
// use, so there is one tested path. It decides nothing about who may ask: the callers do. The order is the point:
//  1. delete their documents in R2,
//  2. delete every row and the person in one all-or-nothing database step.
// If anything fails before step 2 finishes, the person's rows are all still there, they can still sign in, and running it again is safe (a file that
// is already gone is not an error). Nothing needs blocking while it runs: a row added meanwhile is deleted with the rest, and one added after
// step 2 is refused by the database because its person is gone (an upload then removes its own file again).
import { personDataRepository, type PersonDataRepository } from "../repositories/personDataRepository.js";
import { r2DocumentStore, type DocumentStore } from "../repositories/documentStore.js";

export interface PersonDataService {
  /** "deleted", or "not_found" when there is no such person (for example it already finished). A failure of the file store or database is thrown. */
  deleteEverything(personId: number): Promise<"deleted" | "not_found">;
}

export function createPersonDataService(repo: PersonDataRepository, store: DocumentStore): PersonDataService {
  return {
    async deleteEverything(personId) {
      if (!(await repo.exists(personId))) return "not_found";
      const keys = await repo.documentKeys(personId);
      for (const key of keys) await store.delete(key);
      const late = await repo.eraseRows(personId);
      // A document saved by a request that was already running.
      for (const key of late) if (!keys.includes(key)) await store.delete(key);
      return "deleted";
    },
  };
}

export const personDataService = createPersonDataService(personDataRepository, r2DocumentStore);
