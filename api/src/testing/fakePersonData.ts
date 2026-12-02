// Test support only: erasing a person in memory, with the same shape as the SQL (the person, their invitations and their documents go; a
// document's file key is handed back so the file can be removed). `calls` records the order, so a test can prove the steps run in the right one.
import type { PersonDataRepository } from "../repositories/personDataRepository.js";
import type { FakeUsers } from "./fakeUsers.js";

export interface FakePersonData extends PersonDataRepository {
  /** Document keys by person id. */
  documents: Map<number, string[]>;
  calls: string[];
  /** Keys that appear after the keys were read, as a request that was already running would add them. */
  lateKeys: string[];
  failErase: boolean;
}

export function fakePersonData(users: FakeUsers): FakePersonData {
  const documents = new Map<number, string[]>();
  const fake: FakePersonData = {
    documents,
    calls: [],
    lateKeys: [],
    failErase: false,
    async lockOut(personId) {
      fake.calls.push("lock");
      const row = users.rows.find((r) => r.id === personId);
      if (!row) return false;
      row.status = "removed";
      return true;
    },
    async documentKeys(personId) {
      fake.calls.push("keys");
      return [...(documents.get(personId) ?? [])];
    },
    async eraseRows(personId) {
      fake.calls.push("erase");
      if (fake.failErase) throw new Error("database unavailable");
      const row = users.rows.find((r) => r.id === personId);
      const keys = [...(documents.get(personId) ?? []), ...fake.lateKeys];
      documents.delete(personId);
      users.rows.splice(users.rows.indexOf(row!), 1);
      users.invites.splice(0, users.invites.length, ...users.invites.filter((i) => i.email !== row!.email));
      return keys;
    },
  };
  return fake;
}
