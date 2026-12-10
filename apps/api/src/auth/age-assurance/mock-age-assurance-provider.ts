import { checkAge } from '@uk-dating-app/shared';
import type { AgeAssuranceOutcome, AgeAssuranceProvider } from './age-assurance-provider.js';

// Trusts the declared date of birth and checks it with the shared 18+ rule. Tests can force an
// outcome with `respondWith`. Deliberately prints nothing: dates of birth must never reach logs.
export class MockAgeAssuranceProvider implements AgeAssuranceProvider {
  private forced: AgeAssuranceOutcome | undefined;

  assess(dateOfBirth: string): Promise<AgeAssuranceOutcome> {
    if (this.forced) return Promise.resolve(this.forced);
    const result = checkAge(dateOfBirth);
    return Promise.resolve(result.status === 'adult' ? 'adult' : 'under_age');
  }

  respondWith(outcome: AgeAssuranceOutcome | undefined): void {
    this.forced = outcome;
  }
}
