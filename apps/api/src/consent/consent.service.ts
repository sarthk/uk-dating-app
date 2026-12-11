import {
  CONSENT_KINDS,
  CONSENT_WORDING_VERSION,
  type ConsentChoices,
  type ConsentKind,
  type ConsentState,
} from '@uk-dating-app/shared';
import type { Queryable } from '../database/special-category.js';

export type SaveConsentResult =
  | { outcome: 'saved'; state: ConsentState }
  | { outcome: 'stale_wording' }
  | { outcome: 'no_such_member' };

// Records each member's explicit consent for special category data. Runs on the server's own
// connection; the caller has already proved who the member is. Never logs anything.
export class ConsentService {
  constructor(private readonly db: Queryable) {}

  // The consents that currently count: given, not withdrawn, under the current wording.
  async current(userId: string): Promise<ConsentState> {
    const { rows } = await this.db.query<{ kind: ConsentKind }>(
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
    const { rows: members } = await this.db.query('SELECT 1 FROM users WHERE id = $1', [userId]);
    if (members.length === 0) return { outcome: 'no_such_member' };
    for (const kind of CONSENT_KINDS) {
      // Close a withdrawn choice or a consent given under older wording first, then add the new
      // one; the unique index makes a concurrent repeat a no-op.
      await this.db.query(
        `UPDATE member_consents SET withdrawn_at = now()
          WHERE user_id = $1 AND kind = $2 AND withdrawn_at IS NULL
            AND ($3::boolean = false OR wording_version <> $4)`,
        [userId, kind, choices[kind], CONSENT_WORDING_VERSION],
      );
      // Withdrawing consent for gender or orientation also deletes what we hold (UK GDPR Art. 7(3)).
      if (!choices[kind] && kind !== 'face_check') {
        await this.db.query(
          `UPDATE profile_private SET ${kind}_encrypted = NULL WHERE user_id = $1`,
          [userId],
        );
      }
      if (choices[kind]) {
        await this.db.query(
          `INSERT INTO member_consents (user_id, kind, wording_version) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, kind) WHERE withdrawn_at IS NULL DO NOTHING`,
          [userId, kind, CONSENT_WORDING_VERSION],
        );
      }
    }
    return { outcome: 'saved', state: await this.current(userId) };
  }
}
