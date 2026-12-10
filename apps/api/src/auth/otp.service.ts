import { randomInt, timingSafeEqual } from 'node:crypto';
import type { Queryable } from '../database/special-category.js';
import type { AuthHasher } from './auth-hasher.js';
import type { SmsProvider } from './sms/sms-provider.js';

export const OTP_TTL_SECONDS = 600;
export const OTP_MAX_ATTEMPTS = 5;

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
  async requestCode(phone: string): Promise<{ expiresAt: Date }> {
    const phoneHash = this.hasher.phoneHash(phone);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = this.now();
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

  // `phone` must already be normalised to E.164. Only the newest open challenge is ever checked.
  // One statement counts a wrong guess, locks the challenge after OTP_MAX_ATTEMPTS and closes it
  // on a right guess, so two requests at once cannot both use the same code.
  async verifyCode(phone: string, code: string): Promise<VerifyOtpResult> {
    const phoneHash = this.hasher.phoneHash(phone);
    const { rows } = await this.db.query<{ matched: boolean }>(
      `UPDATE otp_challenges AS c SET
         attempts = c.attempts + (CASE WHEN c.code_hash = $2 THEN 0 ELSE 1 END),
         closed_at = CASE WHEN c.code_hash = $2 OR c.attempts + 1 >= $4::int THEN $3::timestamptz END
       WHERE c.id = (
           SELECT id FROM otp_challenges
           WHERE phone_hash = $1 AND closed_at IS NULL
           ORDER BY created_at DESC, id DESC LIMIT 1
         )
         AND c.closed_at IS NULL AND c.expires_at > $3::timestamptz AND c.attempts < $4::int
       RETURNING (c.code_hash = $2) AS matched`,
      [phoneHash, this.hasher.codeHash(phoneHash, code), this.now(), OTP_MAX_ATTEMPTS],
    );
    return rows[0]?.matched === true ? { verified: true, phoneHash } : { verified: false };
  // True only for the right, unexpired, unused code. Each check uses up one of the code's
  // attempts, and a code that has used them all, expired or been used is never accepted.
  // `phone` must already be normalised to E.164. Never log it or the code.
  async verifyCode(phone: string, code: string): Promise<boolean> {
    const phoneHash = this.hasher.phoneHash(phone);
    const now = this.now();

    // The attempt is counted in the same statement that finds the code, so parallel guesses
    // cannot get more than OTP_MAX_ATTEMPTS between them. The outer conditions are re-checked
    // after waiting for a row lock.
    const { rows } = await this.db.query<{ id: string; code_hash: string }>(
      `UPDATE otp_challenges SET attempts = attempts + 1
       WHERE id = (
         SELECT id FROM otp_challenges
         WHERE phone_hash = $1 AND closed_at IS NULL AND expires_at > $2 AND attempts < $3
         ORDER BY created_at DESC LIMIT 1
       ) AND closed_at IS NULL AND attempts < $3
       RETURNING id, code_hash`,
      [phoneHash, now, OTP_MAX_ATTEMPTS],
    );
    const challenge = rows[0];
    if (!challenge) return false;

    const expected = Buffer.from(challenge.code_hash);
    const given = Buffer.from(this.hasher.codeHash(phoneHash, code));
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;

    // Single use: if two correct submissions race, only one of them closes the code.
    const closed = await this.db.query(
      'UPDATE otp_challenges SET closed_at = $2 WHERE id = $1 AND closed_at IS NULL RETURNING id',
      [challenge.id, now],
    );
    return closed.rows.length === 1;
  }
}
