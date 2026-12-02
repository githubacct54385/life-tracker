import { getPool } from "../db/connection.js";

export type PersonRole = "admin" | "user";
export type PersonStatus = "active" | "removed";

export interface Person {
  id: number;
  role: PersonRole;
  status: PersonStatus;
}

interface Row {
  id: string;
  role: PersonRole;
  status: PersonStatus;
}

const toPerson = (row: Row): Person => ({ id: Number(row.id), role: row.role, status: row.status });

/** SQL for the people who use the app (SET-04, ADR-0026). Emails are stored lower-case and never leave the database layer in logs. */
export interface UserRepository {
  /** The person with this email (already lower-case), or undefined. */
  findByEmail(email: string): Promise<Person | undefined>;
  /**
   * Adds the owner as an admin the first time they are seen. Safe to repeat or to run twice at the same moment. (Before every row
   * had to have a person, this also claimed the rows saved before people existed; migration 0012 now does that once and for all.)
   */
  createOwner(email: string): Promise<Person>;
  /** The person with this id, or undefined. The session names a person by id and the row is read on every request (SET-07). */
  findById(id: number): Promise<Person | undefined>;
  /** The person's own email, for checking what they typed to confirm deleting their data (SET-09). Never sent anywhere else. */
  emailOf(id: number): Promise<string | undefined>;
  /** Records a sign-in: the person's last login time is now. */
  touchLogin(id: number): Promise<void>;
  /** Everyone who has a person row, oldest first, for the Admin page (SET-08). Only the columns of `users`: never a person's data. */
  listForAdmin(): Promise<AdminPersonRow[]>;
  /** Sets a person's status and returns them, or undefined when there is no such person. Their data is untouched. */
  setStatus(id: number, status: PersonStatus): Promise<Person | undefined>;
}

export interface AdminPersonRow {
  id: number;
  email: string;
  role: PersonRole;
  status: PersonStatus;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export const userRepository: UserRepository = {
  async findByEmail(email) {
    const result = await getPool().query<Row>("SELECT id, role, status FROM users WHERE email = $1", [email]);
    return result.rows[0] ? toPerson(result.rows[0]) : undefined;
  },

  async createOwner(email) {
    const inserted = await getPool().query<Row>("INSERT INTO users (email, role) VALUES ($1, 'admin') ON CONFLICT (email) DO NOTHING RETURNING id, role, status", [email]);
    const row = inserted.rows[0] ?? (await getPool().query<Row>("SELECT id, role, status FROM users WHERE email = $1", [email])).rows[0]!;
    return toPerson(row);
  },

  async findById(id) {
    const result = await getPool().query<Row>("SELECT id, role, status FROM users WHERE id = $1", [id]);
    return result.rows[0] ? toPerson(result.rows[0]) : undefined;
  },

  async emailOf(id) {
    const result = await getPool().query<{ email: string }>("SELECT email FROM users WHERE id = $1", [id]);
    return result.rows[0]?.email;
  },

  async touchLogin(id) {
    await getPool().query("UPDATE users SET last_login_at = now() WHERE id = $1", [id]);
  },

  async listForAdmin() {
    const result = await getPool().query<{ id: string; email: string; role: PersonRole; status: PersonStatus; created_at: Date; last_login_at: Date | null }>(
      "SELECT id, email, role, status, created_at, last_login_at FROM users ORDER BY id",
    );
    return result.rows.map((r) => ({ id: Number(r.id), email: r.email, role: r.role, status: r.status, createdAt: r.created_at, lastLoginAt: r.last_login_at }));
  },

  async setStatus(id, status) {
    const result = await getPool().query<Row>("UPDATE users SET status = $2 WHERE id = $1 RETURNING id, role, status", [id, status]);
    return result.rows[0] ? toPerson(result.rows[0]) : undefined;
  },
};
