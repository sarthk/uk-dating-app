import {
  CONSENT_KINDS,
  CONSENT_WORDING_VERSION,
  type ConsentChoices,
  type ConsentKind,
  type ConsentState,
} from '@uk-dating-app/shared';
import type { Pool, PoolClient } from 'pg';
import { WITHDRAWAL_COLUMNS, type Queryable } from '../database/special-category.js';

export type SaveConsentResult =
  | { outcome: 'saved'; state: ConsentState }
  | { outcome: 'stale_wording' }
  | { outcome: 'no_such_member' };

// Takes a per-member lock that lasts until the transaction ends. Saving or withdrawing consent and
// writing gender or orientation both take it first, so a write can never slip in after a withdrawal
// has deleted the data.
export async function lockMemberConsent(db: Queryable, userId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `member-consent:${userId}`,
  ]);
}

// Records each member's explicit consent for special category data. Runs on the server's own
// connection; the caller has already proved who the member is. Never logs anything.
export class ConsentService {
  constructor(private readonly pool: Pool) {}

  // The consents that currently count: given, not withdrawn, under the current wording.
  // Pass the transaction's client to read inside it.
  async current(userId: string, db: Queryable = this.pool): Promise<ConsentState> {
    const { rows } = await db.query<{ kind: ConsentKind }>(
      `SELECT kind FROM member_consents
        WHERE user_id = $1 AND withdrawn_at IS NULL AND wording_version = $2`,
      [userId, CONSENT_WORDING_VERSION],
    );
    const given = new Set(rows.map((row) => row.kind));
    return {
      wordingVersion: CONSENT_WORDING_VERSION,
      gender: given.has('gender'),
      orientation: given.has('orientation'),
      face_check: given.has('face_check'),
    };
  }

  async hasConsent(userId: string, kind: ConsentKind): Promise<boolean> {
    return (await this.current(userId))[kind];
  }

  // Applies the member's answer to every kind: `true` records consent (a consent given under an
  // older wording is closed and replaced), `false` withdraws it. A repeat call changes nothing.
  async save(
    userId: string,
    choices: ConsentChoices,
    wordingVersion: string,
  ): Promise<SaveConsentResult> {
    if (wordingVersion !== CONSENT_WORDING_VERSION) return { outcome: 'stale_wording' };
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await lockMemberConsent(client, userId);
      const result = await this.saveLocked(client, userId, choices);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async saveLocked(
    db: PoolClient,
    userId: string,
    choices: ConsentChoices,
  ): Promise<SaveConsentResult> {
    const { rows: members } = await db.query('SELECT 1 FROM users WHERE id = $1', [userId]);
    if (members.length === 0) return { outcome: 'no_such_member' };
    for (const kind of CONSENT_KINDS) {
      // Close a withdrawn choice or a consent given under older wording first, then add the new
      // one; the unique index makes a concurrent repeat a no-op.
      await db.query(
        `UPDATE member_consents SET withdrawn_at = now()
          WHERE user_id = $1 AND kind = $2 AND withdrawn_at IS NULL
            AND ($3::boolean = false OR wording_version <> $4)`,
        [userId, kind, choices[kind], CONSENT_WORDING_VERSION],
      );
      // Withdrawing consent for gender or orientation also deletes what we hold (UK GDPR Art. 7(3)); orientation includes who they want to meet.
      const columns = WITHDRAWAL_COLUMNS[kind];
      if (!choices[kind] && columns) {
        const clear = columns.map((column) => `${column} = NULL`).join(', ');
        await db.query(`UPDATE profile_private SET ${clear} WHERE user_id = $1`, [userId]);
      }
      if (choices[kind]) {
        await db.query(
          `INSERT INTO member_consents (user_id, kind, wording_version) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, kind) WHERE withdrawn_at IS NULL DO NOTHING`,
          [userId, kind, CONSENT_WORDING_VERSION],
        );
      }
    }
    return { outcome: 'saved', state: await this.current(userId, db) };
  }
}
