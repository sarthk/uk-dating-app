import type { Queryable } from '../database/special-category.js';

export type MemberStatus = 'pending' | 'verified' | 'suspended';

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

  // null when there is no such member (for example a deleted account with an old token).
  async findStatusById(userId: string): Promise<MemberStatus | null> {
    const { rows } = await this.db.query<{ status: MemberStatus }>(
      'SELECT status FROM users WHERE id = $1',
      [userId],
    );
    return rows[0]?.status ?? null;
  }
}
