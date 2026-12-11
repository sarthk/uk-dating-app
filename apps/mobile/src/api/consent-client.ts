import {
  CONSENT_WORDING_VERSION,
  type ConsentChoices as ApiConsentChoices,
  type ConsentState,
} from '@uk-dating-app/shared';
import { getApiBaseUrl } from './auth-client';
import type { ConsentChoices } from '../auth/consent';

export type ConsentApiErrorKind = 'session_expired' | 'wording_changed' | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class ConsentApiError extends Error {
  constructor(
    readonly kind: ConsentApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ConsentApiError';
  }
}

export interface ConsentClient {
  // Reads the choices that currently count for the member, so the screen starts from them.
  load(memberToken: string): Promise<ConsentChoices>;
  // Records the member's answer for every kind: true gives consent, false withdraws it.
  save(memberToken: string, choices: ConsentChoices): Promise<ConsentState>;
}

interface ConsentClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const UNAVAILABLE = 'We could not save your choices just now. Please try again shortly.';
const LOAD_UNAVAILABLE = 'We could not load your choices just now. Please try again shortly.';

// The app names the face check `faceCheck`; the API names it `face_check`.
function toApiChoices(choices: ConsentChoices): ApiConsentChoices {
  return {
    gender: choices.gender,
    orientation: choices.orientation,
    face_check: choices.faceCheck,
  };
}

export function createConsentClient(options: ConsentClientOptions = {}): ConsentClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async load(memberToken) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/consents`, {
          headers: { Authorization: `Bearer ${memberToken}` },
        });
      } catch {
        throw new ConsentApiError(
          'unavailable',
          'We could not reach the service. Check your connection and try again.',
        );
      }
      if (response.status === 200) {
        const state = (await response.json()) as ConsentState;
        return {
          gender: state.gender === true,
          orientation: state.orientation === true,
          faceCheck: state.face_check === true,
        };
      }
      if (response.status === 401) {
        throw new ConsentApiError('session_expired', 'Please sign in again.');
      }
      throw new ConsentApiError('unavailable', LOAD_UNAVAILABLE);
    },
    async save(memberToken, choices) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/consents`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            wordingVersion: CONSENT_WORDING_VERSION,
            ...toApiChoices(choices),
          }),
        });
      } catch {
        throw new ConsentApiError(
          'unavailable',
          'We could not reach the service. Check your connection and try again.',
        );
      }
      if (response.status === 200) return (await response.json()) as ConsentState;
      if (response.status === 401) {
        throw new ConsentApiError('session_expired', 'Please sign in again.');
      }
      if (response.status === 409) {
        throw new ConsentApiError(
          'wording_changed',
          'These choices have changed. Please update the app and read them again.',
        );
      }
      throw new ConsentApiError('unavailable', UNAVAILABLE);
    },
  };
}
