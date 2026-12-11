import type { MeResponse, UpdateProfileBody } from '@uk-dating-app/shared';
import { getApiBaseUrl } from './auth-client';

export type ProfileApiErrorKind =
  'session_expired' | 'invalid' | 'incomplete' | 'consent_needed' | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class ProfileApiError extends Error {
  constructor(
    readonly kind: ProfileApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ProfileApiError';
  }
}

export interface ProfileClient {
  // The member's own account and profile (`profile` is null until they have created one).
  load(memberToken: string): Promise<MeResponse>;
  // Changes only the fields given; the API checks them again.
  save(memberToken: string, changes: UpdateProfileBody): Promise<MeResponse>;
}

interface ProfileClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const OFFLINE = 'We could not reach the service. Check your connection and try again.';

export function createProfileClient(options: ProfileClientOptions = {}): ProfileClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function call(
    memberToken: string,
    init: { method: 'GET' } | { method: 'PATCH'; body: string },
    failure: string,
  ): Promise<MeResponse> {
    const headers: Record<string, string> = { Authorization: `Bearer ${memberToken}` };
    if (init.method === 'PATCH') headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/me`, { ...init, headers });
    } catch {
      throw new ProfileApiError('unavailable', OFFLINE);
    }
    if (response.status === 200) return (await response.json()) as MeResponse;
    if (response.status === 401) {
      throw new ProfileApiError('session_expired', 'Please sign in again.');
    }
    if (response.status === 400) {
      throw new ProfileApiError('invalid', 'Some of what you entered needs another look.');
    }
    if (response.status === 422) {
      throw new ProfileApiError(
        'incomplete',
        'Add your name and what you are looking for to create your profile.',
      );
    }
    if (response.status === 403) {
      throw new ProfileApiError(
        'consent_needed',
        'Please agree to us storing that information first.',
      );
    }
    throw new ProfileApiError('unavailable', failure);
  }

  return {
    load: (memberToken) =>
      call(
        memberToken,
        { method: 'GET' },
        'We could not load your profile just now. Please try again shortly.',
      ),
    save: (memberToken, changes) =>
      call(
        memberToken,
        { method: 'PATCH', body: JSON.stringify(changes) },
        'We could not save your profile just now. Please try again shortly.',
      ),
  };
}
