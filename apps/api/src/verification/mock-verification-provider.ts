import { randomUUID } from 'node:crypto';
import type {
  VerificationProvider,
  VerificationSession,
  VerificationSessionRequest,
} from './verification-provider.js';

export const MOCK_SESSION_SECONDS = 15 * 60;

// Hands out fake sessions on an address that cannot be reached. Tests can make the vendor fail
// with `failNext`. Deliberately prints nothing.
export class MockVerificationProvider implements VerificationProvider {
  private failing = false;

  createSession(request: VerificationSessionRequest): Promise<VerificationSession> {
    if (this.failing) return Promise.reject(new Error('Mock vendor is unavailable.'));
    const vendorRef = `mock-${randomUUID()}`;
    return Promise.resolve({
      vendorRef,
      sessionUrl: `https://face-check.mock.invalid/session/${vendorRef}?ref=${request.reference}`,
      expiresInSeconds: MOCK_SESSION_SECONDS,
    });
  }

  failNext(failing: boolean): void {
    this.failing = failing;
  }
}
