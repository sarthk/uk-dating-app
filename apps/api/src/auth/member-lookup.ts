import type { Queryable } from '../database/special-category.js';

export type MemberStatus = 'pending' | 'verified' | 'suspended';

export interface MemberAccess {
  status: MemberStatus;
  dateOfBirth: string;
}

// Finds an existing member from the hash of their phone number. Used only after a code has been
// checked, on the server's own connection (not as a member), because the caller is not signed in yet.
export class MemberLookup {
  constructor(private readonly db: Queryable) {}

  async findIdByPhoneHash(phoneHash: string): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      'SELECT id FROM users WHERE phone_hash = $1',
      [phoneHash],
    );
    return rows[0]?.id ?? null;
  }

  // What the auth guard needs on every request: the account status and the stored date of birth
  // (as YYYY-MM-DD). null when there is no such member (for example a deleted account with an
  // old token). The date of birth is only ever passed to the age rule, never returned to callers.
  async findAccessById(userId: string): Promise<MemberAccess | null> {
    const { rows } = await this.db.query<{ status: MemberStatus; dob: string }>(
      'SELECT status, dob::text AS dob FROM users WHERE id = $1',
      [userId],
    );
    const row = rows[0];
    return row ? { status: row.status, dateOfBirth: row.dob } : null;
  }
}
