// Erasing one person's data (SET-08, SET-09, ADR-0026): the one routine both the admin's "Delete data" and the person's own "Delete my data"
// use, so there is one tested path. It decides nothing about who may ask: the callers do. The order is the point:
//  1. block the person (so nothing new arrives while this runs),
//  2. delete their documents in R2,
//  3. delete every row and the person in one all-or-nothing database step.
// If anything fails before step 3 finishes, the person's rows are still there and running it again is safe (a file that is already gone is not an error).
import { personDataRepository, type PersonDataRepository } from "../repositories/personDataRepository.js";
import { r2DocumentStore, type DocumentStore } from "../repositories/documentStore.js";

export interface PersonDataService {
  /** "deleted", or "not_found" when there is no such person (for example it already finished). A failure of the file store or database is thrown. */
  deleteEverything(personId: number): Promise<"deleted" | "not_found">;
}

export function createPersonDataService(repo: PersonDataRepository, store: DocumentStore): PersonDataService {
  return {
    async deleteEverything(personId) {
      if (!(await repo.lockOut(personId))) return "not_found";
      const keys = await repo.documentKeys(personId);
      for (const key of keys) await store.delete(key);
      const late = await repo.eraseRows(personId);
      // A document saved by a request that was already running when the person was blocked.
      for (const key of late) if (!keys.includes(key)) await store.delete(key);
      return "deleted";
    },
  };
}

export const personDataService = createPersonDataService(personDataRepository, r2DocumentStore);
