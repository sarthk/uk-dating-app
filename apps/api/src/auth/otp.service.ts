import { randomInt, timingSafeEqual } from 'node:crypto';
import type { Queryable } from '../database/special-category.js';
import type { AuthHasher } from './auth-hasher.js';
import type { SmsProvider } from './sms/sms-provider.js';

export const OTP_TTL_SECONDS = 600;
export const OTP_MAX_ATTEMPTS = 5;
// At most this many codes can be requested for one number in each window.
export const OTP_REQUEST_LIMIT = 3;
export const OTP_REQUEST_WINDOW_SECONDS = 600;

// Carries no phone number or code, so it is safe to log.
export class OtpRateLimitedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many codes requested for this number.');
  }
}

// Wrong, expired, used, replaced and locked-out codes all look the same to the caller, so the
// answer cannot be used to learn anything about a number.
export type VerifyOtpResult = { verified: true; phoneHash: string } | { verified: false };

export class OtpService {
  constructor(
    private readonly db: Queryable,
    private readonly hasher: AuthHasher,
    private readonly sms: SmsProvider,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // `phone` must already be normalised to E.164. Never log it or the code.
  // Throws OtpRateLimitedError, before anything is stored or sent, once the number has used up its
  // requests for the window. The answer is the same for members and non-members.
  async requestCode(phone: string): Promise<{ expiresAt: Date }> {
    const phoneHash = this.hasher.phoneHash(phone);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = this.now();
    await this.takeRequestSlot(phoneHash, now);
    const expiresAt = new Date(now.getTime() + OTP_TTL_SECONDS * 1000);

    // One statement, so a new request closes any older open code for this phone atomically.
    await this.db.query(
      `WITH replaced AS (
         UPDATE otp_challenges SET closed_at = $4 WHERE phone_hash = $1 AND closed_at IS NULL
       )
       INSERT INTO otp_challenges (phone_hash, code_hash, expires_at) VALUES ($1, $2, $3)`,
      [phoneHash, this.hasher.codeHash(phoneHash, code), expiresAt, now],
    );

    await this.sms.send(
      phone,
      `Your verification code is ${code}. It expires in ${OTP_TTL_SECONDS / 60} minutes. Do not share it with anyone.`,
    );

    return { expiresAt };
  }

  // One atomic upsert counts the request. When the window has run out it starts a new one;
  // otherwise it only counts while under the limit, and returns no row once the limit is reached.
  // Parallel requests queue on the row lock and re-check the condition, so they cannot exceed it.
  private async takeRequestSlot(phoneHash: string, now: Date): Promise<void> {
    const { rows } = await this.db.query(
      `INSERT INTO otp_request_limits AS l (phone_hash, window_start, requests)
       VALUES ($1, $2::timestamptz, 1)
       ON CONFLICT (phone_hash) DO UPDATE SET
         window_start = CASE WHEN l.window_start + make_interval(secs => $3::int) <= $2::timestamptz
                             THEN $2::timestamptz ELSE l.window_start END,
         requests = CASE WHEN l.window_start + make_interval(secs => $3::int) <= $2::timestamptz
                         THEN 1 ELSE l.requests + 1 END
       WHERE l.window_start + make_interval(secs => $3::int) <= $2::timestamptz
          OR l.requests < $4::int
       RETURNING l.requests`,
      [phoneHash, now, OTP_REQUEST_WINDOW_SECONDS, OTP_REQUEST_LIMIT],
    );
    if (rows.length === 1) return;

    const { rows: window } = await this.db.query<{ window_start: Date }>(
      'SELECT window_start FROM otp_request_limits WHERE phone_hash = $1',
      [phoneHash],
    );
    const windowStart = window[0]?.window_start ?? now;
    const resetAt = windowStart.getTime() + OTP_REQUEST_WINDOW_SECONDS * 1000;
    throw new OtpRateLimitedError(Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)));
  }

  // `phone` must already be normalised to E.164. Never log it or the code. Only the newest open
  // challenge is checked. Each check uses up one attempt; a code that has used them all, expired,
  // been replaced or been used is never accepted.
  async verifyCode(phone: string, code: string): Promise<VerifyOtpResult> {
    const phoneHash = this.hasher.phoneHash(phone);
    const now = this.now();

    // The attempt is counted in the same statement that finds the code, so parallel guesses cannot
    // get more than OTP_MAX_ATTEMPTS between them (the outer conditions are re-checked after
    // waiting for a row lock). The last attempt also closes the code.
    const { rows } = await this.db.query<{ id: string; code_hash: string; closed: boolean }>(
      `UPDATE otp_challenges SET
         attempts = attempts + 1,
         closed_at = CASE WHEN attempts + 1 >= $3::int THEN $2::timestamptz END
       WHERE id = (
           SELECT id FROM otp_challenges
           WHERE phone_hash = $1 AND closed_at IS NULL
           ORDER BY created_at DESC, id DESC LIMIT 1
         )
         AND closed_at IS NULL AND expires_at > $2::timestamptz AND attempts < $3::int
       RETURNING id, code_hash, (closed_at IS NOT NULL) AS closed`,
      [phoneHash, now, OTP_MAX_ATTEMPTS],
    );
    const challenge = rows[0];
    if (!challenge) return { verified: false };

    const expected = Buffer.from(challenge.code_hash);
    const given = Buffer.from(this.hasher.codeHash(phoneHash, code));
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return { verified: false };
    }
    if (challenge.closed) return { verified: true, phoneHash };

    // Single use: if two correct submissions race, only one of them closes the code.
    const closed = await this.db.query(
      'UPDATE otp_challenges SET closed_at = $2 WHERE id = $1 AND closed_at IS NULL RETURNING id',
      [challenge.id, now],
    );
    return closed.rows.length === 1 ? { verified: true, phoneHash } : { verified: false };
  }
}
