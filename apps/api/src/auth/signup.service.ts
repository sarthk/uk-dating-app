import { checkAge } from '@uk-dating-app/shared';
import type { AgeAssuranceProvider } from './age-assurance/age-assurance-provider.js';
import { DEFAULT_UNDER_18_LOCKOUT_DAYS } from './under-18-lockout-config.js';
import type { Queryable } from '../database/special-category.js';

export type SignupResult =
  | { outcome: 'created'; userId: string }
  | { outcome: 'under_age' }
  | { outcome: 'locked_out' }
  | { outcome: 'unconfirmed' }
  | { outcome: 'already_member' };

// Creates the member row, but only for someone confirmed as an adult. Under-18 and unconfirmed
// answers create no member row and the date of birth is never stored or logged. The adult answer
// must come from the age-assurance provider and also pass the shared 18+ rule, so a faulty
// provider cannot put a child's date of birth into the database.
// An under-18 answer also locks the phone number out for a while (only its keyed hash and an end
// time are kept), so the same person cannot straight away try another date of birth. This is a
// self-declaration gate; real age assurance happens in the face check (VerificationService).
export class SignupService {
  constructor(
    private readonly db: Queryable,
    private readonly ageAssurance: AgeAssuranceProvider,
    private readonly lockoutDays: number = DEFAULT_UNDER_18_LOCKOUT_DAYS,
  ) {}

  async signUp(phoneHash: string, dateOfBirth: string): Promise<SignupResult> {
    const { rows: locks } = await this.db.query(
      'SELECT 1 FROM under_age_lockouts WHERE phone_hash = $1 AND locked_until > now()',
      [phoneHash],
    );
    if (locks.length > 0) return { outcome: 'locked_out' };

    const outcome = await this.ageAssurance.assess(dateOfBirth);
    if (outcome === 'unconfirmed') return { outcome: 'unconfirmed' };
    if (outcome !== 'adult' || checkAge(dateOfBirth).status !== 'adult') {
      await this.db.query(
        `INSERT INTO under_age_lockouts (phone_hash, locked_until)
         VALUES ($1, now() + make_interval(days => $2))
         ON CONFLICT (phone_hash) DO UPDATE SET locked_until = EXCLUDED.locked_until`,
        [phoneHash, this.lockoutDays],
      );
      return { outcome: 'under_age' };
    }

    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO users (phone_hash, dob) VALUES ($1, $2)
       ON CONFLICT (phone_hash) DO NOTHING
       RETURNING id`,
      [phoneHash, dateOfBirth],
    );
    const created = rows[0];
    if (!created) return { outcome: 'already_member' };
    // An expired marker is no longer needed once the number has an account.
    await this.db.query('DELETE FROM under_age_lockouts WHERE phone_hash = $1', [phoneHash]);
    return { outcome: 'created', userId: created.id };
  }
}
