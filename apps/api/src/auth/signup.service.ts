import { checkAge } from '@uk-dating-app/shared';
import type { AgeAssuranceProvider } from './age-assurance/age-assurance-provider.js';
import type { Queryable } from '../database/special-category.js';

export type SignupResult =
  | { outcome: 'created'; userId: string }
  | { outcome: 'under_age' }
  | { outcome: 'unconfirmed' }
  | { outcome: 'already_member' };

// Creates the member row, but only for someone confirmed as an adult. Under-18 and unconfirmed
// answers store nothing at all, and the date of birth is never logged. The adult answer must come
// from the age-assurance provider and also pass the shared 18+ rule, so a faulty provider
// cannot put a child's date of birth into the database.
export class SignupService {
  constructor(
    private readonly db: Queryable,
    private readonly ageAssurance: AgeAssuranceProvider,
  ) {}

  async signUp(phoneHash: string, dateOfBirth: string): Promise<SignupResult> {
    const outcome = await this.ageAssurance.assess(dateOfBirth);
    if (outcome === 'unconfirmed') return { outcome: 'unconfirmed' };
    if (outcome !== 'adult' || checkAge(dateOfBirth).status !== 'adult') {
      return { outcome: 'under_age' };
    }

    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO users (phone_hash, dob) VALUES ($1, $2)
       ON CONFLICT (phone_hash) DO NOTHING
       RETURNING id`,
      [phoneHash, dateOfBirth],
    );
    const created = rows[0];
    return created ? { outcome: 'created', userId: created.id } : { outcome: 'already_member' };
  }
}
