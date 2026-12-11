import type { Preferences, PreferencesBody } from '@uk-dating-app/shared';
import { getApiBaseUrl } from './auth-client';

export type PreferencesApiErrorKind = 'session_expired' | 'invalid' | 'not_allowed' | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class PreferencesApiError extends Error {
  constructor(
    readonly kind: PreferencesApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'PreferencesApiError';
  }
}

export interface PreferencesClient {
  // The member's own preferences (the defaults until they have saved some).
  load(memberToken: string): Promise<Preferences>;
  // Replaces the whole set; the API checks it again.
  save(memberToken: string, preferences: PreferencesBody): Promise<Preferences>;
}

interface PreferencesClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const OFFLINE = 'We could not reach the service. Check your connection and try again.';

export function createPreferencesClient(options: PreferencesClientOptions = {}): PreferencesClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function call(
    memberToken: string,
    init: { method: 'GET' } | { method: 'PUT'; body: string },
    failure: string,
  ): Promise<Preferences> {
    const headers: Record<string, string> = { Authorization: `Bearer ${memberToken}` };
    if (init.method === 'PUT') headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/me/preferences`, { ...init, headers });
    } catch {
      throw new PreferencesApiError('unavailable', OFFLINE);
    }
    if (response.status === 200) return (await response.json()) as Preferences;
    if (response.status === 401) {
      throw new PreferencesApiError('session_expired', 'Please sign in again.');
    }
    if (response.status === 400) {
      throw new PreferencesApiError('invalid', 'Some of what you chose needs another look.');
    }
    if (response.status === 403) {
      throw new PreferencesApiError(
        'not_allowed',
        'Your account cannot do that just now. If you think this is a mistake, please contact support.',
      );
    }
    throw new PreferencesApiError('unavailable', failure);
  }

  return {
    load: (memberToken) =>
      call(
        memberToken,
        { method: 'GET' },
        'We could not load your preferences just now. Please try again shortly.',
      ),
    save: (memberToken, preferences) =>
      call(
        memberToken,
        { method: 'PUT', body: JSON.stringify(preferences) },
        'We could not save your preferences just now. Please try again shortly.',
      ),
  };
}
