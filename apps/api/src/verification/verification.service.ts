import { randomUUID } from 'node:crypto';
import type { ConsentService } from '../consent/consent.service.js';
import type { FieldKeyProvider } from '../crypto/field-encryption.js';
import { type Queryable, sealVerificationResult } from '../database/special-category.js';
import type { VerificationProvider } from './verification-provider.js';

export const FACE_CHECK_METHOD = 'face_check';
// Each session is a paid vendor call, so one member can only start a few an hour.
export const MAX_SESSIONS_PER_HOUR = 5;
const WINDOW_SECONDS = 60 * 60;
// A vendor session lasts 15 minutes; a result is accepted for that plus a 15-minute grace period for slow delivery.
export const RESULT_ACCEPT_SECONDS = 30 * 60;

export type StartSessionResult =
  | { outcome: 'started'; sessionUrl: string; expiresInSeconds: number }
  | { outcome: 'already_verified' }
  | { outcome: 'consent_required' }
  | { outcome: 'rate_limited'; retryAfterSeconds: number }
  | { outcome: 'no_such_member' };

// `under_age` means the vendor's age estimate from the selfie is below 18. This is where real age
// assurance happens (Online Safety Act): the date of birth at sign-up is only a self-declaration.
export type VerificationOutcome = 'passed' | 'failed' | 'under_age';

// Starts face checks and records their results. Runs on the server's own connection because members cannot write to
// `verifications` (nobody can verify themselves); the caller has already proved who the member is.
export class VerificationService {
  constructor(
    private readonly db: Queryable,
    private readonly provider: VerificationProvider,
    private readonly keys: FieldKeyProvider,
    private readonly consent: Pick<ConsentService, 'hasConsent'>,
  ) {}

  async startSession(userId: string): Promise<StartSessionResult> {
    const { rows: users } = await this.db.query<{ status: string }>(
      'SELECT status FROM users WHERE id = $1',
      [userId],
    );
    const user = users[0];
    if (!user) return { outcome: 'no_such_member' };
    if (user.status === 'verified') return { outcome: 'already_verified' };
    // A face check is a biometric estimate (special category data, UK GDPR Article 9): without the
    // member's recorded, current, explicit consent no vendor session is started, whatever the client does.
    if (!(await this.consent.hasConsent(userId, 'face_check'))) {
      return { outcome: 'consent_required' };
    }

    const { rows: recent } = await this.db.query<{ started: number; oldest: Date | null }>(
      `SELECT count(*)::int AS started, min(created_at) AS oldest
         FROM verifications
        WHERE user_id = $1 AND method = $2
          AND created_at > now() - make_interval(secs => $3)`,
      [userId, FACE_CHECK_METHOD, WINDOW_SECONDS],
    );
    const started = recent[0]?.started ?? 0;
    const oldest = recent[0]?.oldest ?? null;
    if (started >= MAX_SESSIONS_PER_HOUR) {
      const waitMs = oldest ? oldest.getTime() + WINDOW_SECONDS * 1000 - Date.now() : 0;
      return { outcome: 'rate_limited', retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }

    // The vendor is called first, so a vendor failure leaves no half-made row behind.
    const id = randomUUID();
    const session = await this.provider.createSession({ reference: id });
    await this.db.query(
      'INSERT INTO verifications (id, user_id, method, vendor_ref) VALUES ($1, $2, $3, $4)',
      [id, userId, FACE_CHECK_METHOD, session.vendorRef],
    );
    return {
      outcome: 'started',
      sessionUrl: session.sessionUrl,
      expiresInSeconds: session.expiresInSeconds,
    };
  }

  // Stores the vendor's result for a session, once. Only a session that has no result yet is
  // changed, so a repeated or forged delivery cannot flip an earlier answer. A pass makes a pending
  // member verified (a suspended member stays suspended); a fail adds the check to the review
  // queue; an under-18 age estimate also suspends a pending or an already verified member (an earlier pass in
  // another session does not outweigh it) until a person has looked. It is one statement, so a crash cannot leave a result without its follow-up.
  // A session older than RESULT_ACCEPT_SECONDS is closed off: a late result is not recorded.
  // Returns false when there was nothing to record.
  async recordResult(verificationId: string, outcome: VerificationOutcome): Promise<boolean> {
    const passed = outcome === 'passed';
    const underAge = outcome === 'under_age';
    const { rows } = await this.db.query<{ recorded: number }>(
      `WITH recorded AS (
         UPDATE verifications
            SET result_encrypted = $2, checked_at = now()
          WHERE id = $1 AND method = $3 AND result_encrypted IS NULL
            AND created_at > now() - make_interval(secs => $6)
          RETURNING id, user_id
       ),
       verified AS (
         UPDATE users SET status = 'verified'
          WHERE $4::boolean AND status = 'pending' AND id IN (SELECT user_id FROM recorded)
          RETURNING id
       ),
       suspended AS (
         UPDATE users SET status = 'suspended'
          WHERE $5::boolean AND status IN ('pending', 'verified') AND id IN (SELECT user_id FROM recorded)
          RETURNING id
       ),
       queued AS (
         INSERT INTO verification_reviews (verification_id, user_id)
         SELECT id, user_id FROM recorded WHERE NOT $4::boolean
         RETURNING id
       )
       SELECT (SELECT count(*) FROM recorded)::int AS recorded`,
      [
        verificationId,
        sealVerificationResult(this.keys, verificationId, outcome),
        FACE_CHECK_METHOD,
        passed,
        underAge,
        RESULT_ACCEPT_SECONDS,
      ],
    );
    return (rows[0]?.recorded ?? 0) > 0;
  }
}
