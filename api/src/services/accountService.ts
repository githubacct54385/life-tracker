// A person's own account actions (SET-09). Today: delete all of my data. It takes no person id: it is always the person this request is for,
// so there is no way to name someone else (AC-SET-09.5). It uses the same routine as the admin's "Delete data" (AC-SET-09.3).
import { currentUserId } from "../repositories/requestPerson.js";
import { userRepository, type UserRepository } from "../repositories/userRepository.js";
import { personDataService, type PersonDataService } from "./personDataService.js";

export type AccountRefusal = "not_found" | "cannot_delete_admin" | "confirmation_mismatch";
export type AccountResult<T> = { ok: true; value: T } | { ok: false; error: AccountRefusal };

export interface AccountService {
  /**
   * Permanently deletes this person's data and their account. `typedEmail` must be their own email. An admin cannot do this in version 1
   * (an admin leaves only by the owner changing the database, ADR-0026). Returns the day it was done, as a date in UTC.
   */
  deleteMyData(typedEmail: string): Promise<AccountResult<{ on: string }>>;
}

export function createAccountService(users: UserRepository, personData: PersonDataService, options: { now?: () => Date } = {}): AccountService {
  const now = options.now ?? (() => new Date());
  return {
    async deleteMyData(typedEmail) {
      const id = currentUserId();
      const me = await users.findById(id);
      const email = await users.emailOf(id);
      if (!me || email === undefined) return { ok: false, error: "not_found" };
      if (me.role === "admin") return { ok: false, error: "cannot_delete_admin" };
      if (typedEmail.trim().toLowerCase() !== email) return { ok: false, error: "confirmation_mismatch" };
      const on = now().toISOString().slice(0, 10);
      return (await personData.deleteEverything(id)) === "deleted" ? { ok: true, value: { on } } : { ok: false, error: "not_found" };
    },
  };
}

export const accountService = createAccountService(userRepository, personDataService);
