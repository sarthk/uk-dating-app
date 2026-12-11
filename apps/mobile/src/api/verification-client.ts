import type { StartVerificationResponse } from '@uk-dating-app/shared';
import { getApiBaseUrl } from './auth-client';

export type VerificationApiErrorKind =
  'session_expired' | 'already_verified' | 'consent_required' | 'rate_limited' | 'unavailable';

// Messages are written for members (UK English) and contain nothing from the response body
// beyond fixed sentences, so they are safe to show and cannot leak into a log.
export class VerificationApiError extends Error {
  constructor(
    readonly kind: VerificationApiErrorKind,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'VerificationApiError';
  }
}

export interface VerificationClient {
  startSession(memberToken: string): Promise<StartVerificationResponse>;
}

interface VerificationClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const UNAVAILABLE = 'We could not start your face check just now. Please try again shortly.';

export function createVerificationClient(
  options: VerificationClientOptions = {},
): VerificationClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async startSession(memberToken) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/verification/session`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${memberToken}` },
        });
      } catch {
        throw new VerificationApiError(
          'unavailable',
          'We could not reach the service. Check your connection and try again.',
        );
      }
      if (response.status === 201) {
        return (await response.json()) as StartVerificationResponse;
      }
      if (response.status === 401) {
        throw new VerificationApiError('session_expired', 'Please sign in again.');
      }
      if (response.status === 403) {
        throw new VerificationApiError(
          'consent_required',
          'We need your permission for a face check first. Please review your choices.',
        );
      }
      if (response.status === 409) {
        throw new VerificationApiError(
          'already_verified',
          'You have already passed your face check.',
        );
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        throw new VerificationApiError(
          'rate_limited',
          'You have started too many face checks. Please wait a while and try again.',
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
        );
      }
      throw new VerificationApiError('unavailable', UNAVAILABLE);
    },
  };
}
