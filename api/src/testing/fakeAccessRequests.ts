// Test support only: requests for access in memory, with the same rules as the SQL (one row per email, newest first).
import type { AccessRequestRepository, AccessRequestRow } from "../repositories/accessRequestRepository.js";

export interface FakeAccessRequests extends AccessRequestRepository {
  rows: AccessRequestRow[];
}

export function fakeAccessRequests(now: () => Date = () => new Date()): FakeAccessRequests {
  const rows: AccessRequestRow[] = [];
  let next = 1;
  return {
    rows,
    async deleteOlderThan(cutoff) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.createdAt < cutoff) rows.splice(i, 1);
    },
    async count() {
      return rows.length;
    },
    async findByEmail(email) {
      return rows.find((r) => r.email === email);
    },
    async findById(id) {
      return rows.find((r) => r.id === id);
    },
    async upsert(email, message) {
      const found = rows.find((r) => r.email === email);
      if (found) {
        if (message !== "") found.message = message;
        return { created: false };
      }
      rows.push({ id: next++, email, message, createdAt: now() });
      return { created: true };
    },
    async list() {
      return [...rows].reverse();
    },
    async remove(id) {
      const at = rows.findIndex((r) => r.id === id);
      if (at < 0) return false;
      rows.splice(at, 1);
      return true;
    },
  };
}
