import { MockAgeAssuranceProvider } from './mock-age-assurance-provider.js';

// Every age-assurance vendor sits behind this interface (CLAUDE.md: no real vendors wired in dev
// or tests). Online Safety Act duty: confirm an adult before anyone can reach other profiles.
// This only checks the date of birth a person declares (self-declaration); the age estimate in the
// face check (VerificationService) is the real age assurance. A real adapter must never log the date of birth or any document data.
export const AGE_ASSURANCE_PROVIDER = Symbol('AGE_ASSURANCE_PROVIDER');

// `unconfirmed` means the provider could not decide; sign-up treats it like under age.
export type AgeAssuranceOutcome = 'adult' | 'under_age' | 'unconfirmed';

export interface AgeAssuranceProvider {
  // `dateOfBirth` is an ISO date (YYYY-MM-DD) the person declared.
  assess(dateOfBirth: string): Promise<AgeAssuranceOutcome>;
}

// Only the mock exists until the owner picks and contracts a vendor, so production refuses to
// start rather than silently waving everyone through.
export function createAgeAssuranceProvider(nodeEnv: string | undefined): AgeAssuranceProvider {
  if (nodeEnv === 'production') {
    throw new Error('No age-assurance provider is configured for production.');
  }
  return new MockAgeAssuranceProvider();
}
