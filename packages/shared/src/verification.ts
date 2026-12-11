import { z } from 'zod';

// What a member gets back after starting a face check. The address belongs to the verification
// vendor and is only good for a short time; the app opens it to run the live check.
export interface StartVerificationResponse {
  sessionUrl: string;
  expiresInSeconds: number;
}

// Body of the vendor's result delivery (POST /verification/result). `reference` is our own opaque
// id for the check (the `verifications` row id) that we gave the vendor when the session began.
// The outcome is only passed, failed or under_age (the age estimate from the selfie is below 18): no scores, images or video ever reach us.
export const verificationResultBodySchema = z.strictObject({
  reference: z.uuid({ message: 'Invalid reference.' }),
  outcome: z.enum(['passed', 'failed', 'under_age'], { message: 'Invalid outcome.' }),
});

export type VerificationResultBody = z.output<typeof verificationResultBodySchema>;
