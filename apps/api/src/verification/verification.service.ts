import { randomUUID } from 'node:crypto';
import type { Queryable } from '../database/special-category.js';
import type { VerificationProvider } from './verification-provider.js';

export const FACE_CHECK_METHOD = 'face_check';
// Each session is a paid vendor call, so one member can only start a few an hour.
export const MAX_SESSIONS_PER_HOUR = 5;
const WINDOW_SECONDS = 60 * 60;

export type StartSessionResult =
  | { outcome: 'started'; sessionUrl: string; expiresInSeconds: number }
  | { outcome: 'already_verified' }
  | { outcome: 'rate_limited'; retryAfterSeconds: number }
  | { outcome: 'no_such_member' };

// Starts face checks. Runs on the server's own connection because members cannot write to
// `verifications` (nobody can verify themselves); the caller has already proved who the member is.
export class VerificationService {
  constructor(
    private readonly db: Queryable,
    private readonly provider: VerificationProvider,
  ) {}

  async startSession(userId: string): Promise<StartSessionResult> {
    const { rows: users } = await this.db.query<{ status: string }>(
      'SELECT status FROM users WHERE id = $1',
      [userId],
    );
    const user = users[0];
    if (!user) return { outcome: 'no_such_member' };
    if (user.status === 'verified') return { outcome: 'already_verified' };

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
}
