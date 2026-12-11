import { z } from 'zod';

// Explicit consent for each kind of special category data (UK GDPR Article 9), asked separately
// and never pre-set. `face_check` covers the biometric estimate used for the face check.
export const CONSENT_KINDS = ['gender', 'orientation', 'face_check'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

// Bump this whenever the wording of the consent screen changes in a way that needs fresh consent.
// A consent given under an older wording no longer counts (UK GDPR Article 7: be able to
// demonstrate what the member agreed to).
export const CONSENT_WORDING_VERSION = '2026-12-1';

export type ConsentChoices = Record<ConsentKind, boolean>;

// Body of PUT /consents: the member's answer to every kind in one go. `true` gives consent,
// `false` withdraws it. `wordingVersion` is the wording the member was shown.
export const consentBodySchema = z.strictObject({
  wordingVersion: z.string({ message: 'Invalid wording version.' }),
  gender: z.boolean({ message: 'Invalid choice.' }),
  orientation: z.boolean({ message: 'Invalid choice.' }),
  face_check: z.boolean({ message: 'Invalid choice.' }),
});

export type ConsentBody = z.output<typeof consentBodySchema>;

// What GET /consents and PUT /consents answer: the consents that currently count.
export interface ConsentState extends ConsentChoices {
  wordingVersion: string;
}
