// Who is making this request, as a person with an id (SET-04, ADR-0026). Today the only way in is the owner's Cloudflare Access
// token (ownerGuard has already checked it), so the owner's row is made the first time they are seen. Later stories add other
// ways in (Google sign-in, invitations) without changing how the rest of the app asks "whose data is this?".
import { userRepository, type Person, type UserRepository } from "../repositories/userRepository.js";
import { currentUserId, withRequestUser } from "../repositories/requestPerson.js";

export type { Person };

export interface PeopleService {
  /** The owner's person row (created on first sight). The caller has already verified the owner's identity. */
  ensureOwner(email: string): Promise<Person>;
  /** Runs one request for one person: every query inside is limited to that person's rows. */
  runAs<T>(personId: number, run: () => Promise<T>): Promise<T>;
  /** The person a sign-in session names, read fresh on every request so removing access takes effect at once (SET-07). */
  byId(personId: number): Promise<Person | undefined>;
  /** The person this request is for, read fresh from their row. Undefined if the row is gone. Throws if no person is set (fail closed). */
  current(): Promise<Person | undefined>;
  /** The address of the person this request is for (their own, never anyone else's). Undefined if the row is gone. */
  currentEmail(): Promise<string | undefined>;
}

export function createPeopleService(repo: UserRepository): PeopleService {
  return {
    async ensureOwner(email) {
      const normalised = email.trim().toLowerCase();
      return (await repo.findByEmail(normalised)) ?? repo.createOwner(normalised);
    },
    runAs: (personId, run) => withRequestUser(personId, run),
    byId: (personId) => repo.findById(personId),
    current: () => repo.findById(currentUserId()),
    currentEmail: () => repo.emailOf(currentUserId()),
  };
}

export const peopleService = createPeopleService(userRepository);
