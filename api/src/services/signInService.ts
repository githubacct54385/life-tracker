// Who may sign in (ADR-0026, SET-07, AC-SET-07.2). The caller has already verified the email with Google. This decides whether that
// email becomes a session, and answers the same way for every refusal, so nobody can learn whether an address has an account.
import { inviteRepository, type InviteRepository } from "../repositories/inviteRepository.js";
import { userRepository, type Person, type UserRepository } from "../repositories/userRepository.js";

/** An invite stays open this long unless told otherwise. */
export const INVITE_DAYS = 14;
const DAY_MS = 86_400_000;

export interface SignInService {
  /**
   * The person who may sign in with this verified email, or undefined. Three ways in, and only these:
   * 1. the email already has an active person row;
   * 2. the email is the owner's (`ownerEmail`, a Worker setting), who becomes the admin the first time;
   * 3. the email has an open, unexpired invite, which is used up.
   * A removed person gets nothing, even with a new invite, until an admin restores them. A sign-in records the last login time.
   */
  admit(email: string, ownerEmail: string | undefined): Promise<Person | undefined>;
  /** Makes (or renews) an invite for one Google email. Throws a plain Error for an address that cannot be a Google email. */
  invite(email: string, days?: number): Promise<void>;
}

const looksLikeEmail = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export function createSignInService(users: UserRepository, invites: InviteRepository, options: { now?: () => Date } = {}): SignInService {
  const now = options.now ?? (() => new Date());
  return {
    async admit(rawEmail, ownerEmail) {
      const email = rawEmail.trim().toLowerCase();
      let person = await users.findByEmail(email);
      if (!person && ownerEmail && email === ownerEmail.trim().toLowerCase()) person = await users.createOwner(email);
      if (!person) person = await invites.redeem(email);
      if (!person || person.status !== "active") return undefined;
      await users.touchLogin(person.id);
      return person;
    },

    async invite(rawEmail, days = INVITE_DAYS) {
      const email = rawEmail.trim().toLowerCase();
      if (!looksLikeEmail(email)) throw new Error("That does not look like an email address.");
      if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("An invite lasts between 1 and 90 days.");
      await invites.create(email, new Date(now().getTime() + days * DAY_MS));
    },
  };
}

export const signInService = createSignInService(userRepository, inviteRepository);
