import type { Queryable } from '../database/special-category.js';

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
}
