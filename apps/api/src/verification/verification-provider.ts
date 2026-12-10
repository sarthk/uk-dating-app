import { MockVerificationProvider } from './mock-verification-provider.js';

// Every face-check vendor sits behind this interface (CLAUDE.md: no real vendors wired in dev or
// tests; the vendor is not chosen yet). The vendor compares a short video selfie with the profile
// photos. We never receive or store the video: only a result and the vendor's reference.
// A real adapter must never log names, photos, video or biometric results.
export const VERIFICATION_PROVIDER = Symbol('VERIFICATION_PROVIDER');

export interface VerificationSessionRequest {
  // Our own opaque id for this check (the `verifications` row id), so the vendor's result can be
  // matched back to it. Never a phone number, name or date of birth.
  reference: string;
}

export interface VerificationSession {
  // The vendor's id for the session, stored as `verifications.vendor_ref`.
  vendorRef: string;
  // Where the app sends the member to run the live check.
  sessionUrl: string;
  expiresInSeconds: number;
}

export interface VerificationProvider {
  createSession(request: VerificationSessionRequest): Promise<VerificationSession>;
}

// Only the mock exists until the owner picks and contracts a vendor, so production refuses to
// start rather than letting people skip the face check.
export function createVerificationProvider(nodeEnv: string | undefined): VerificationProvider {
  if (nodeEnv === 'production') {
    throw new Error('No face-check provider is configured for production.');
  }
  return new MockVerificationProvider();
}
