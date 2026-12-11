import type { MeetingPreference, MeetingPreferenceBody } from '@uk-dating-app/shared';
import { getApiBaseUrl } from './auth-client';

export type MeetingPreferenceApiErrorKind =
  'session_expired' | 'invalid' | 'consent_needed' | 'not_allowed' | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class MeetingPreferenceApiError extends Error {
  constructor(
    readonly kind: MeetingPreferenceApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'MeetingPreferenceApiError';
  }
}

export interface MeetingPreferenceClient {
  // The member's own answers, or null until they have saved them.
  load(memberToken: string): Promise<MeetingPreference | null>;
  // Replaces both answers; refused unless the member has agreed to us storing their orientation.
  save(memberToken: string, preference: MeetingPreferenceBody): Promise<MeetingPreference>;
}

interface MeetingPreferenceClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const OFFLINE = 'We could not reach the service. Check your connection and try again.';

export function createMeetingPreferenceClient(
  options: MeetingPreferenceClientOptions = {},
): MeetingPreferenceClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function call(
    memberToken: string,
    init: { method: 'GET' } | { method: 'PUT'; body: string },
    failure: string,
  ): Promise<MeetingPreference | null> {
    const headers: Record<string, string> = { Authorization: `Bearer ${memberToken}` };
    if (init.method === 'PUT') headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/me/meeting-preference`, { ...init, headers });
    } catch {
      throw new MeetingPreferenceApiError('unavailable', OFFLINE);
    }
    if (response.status === 200) {
      const body = (await response.json()) as { meetingPreference: MeetingPreference | null };
      return body.meetingPreference;
    }
    if (response.status === 401) {
      throw new MeetingPreferenceApiError('session_expired', 'Please sign in again.');
    }
    if (response.status === 400) {
      throw new MeetingPreferenceApiError('invalid', 'Some of what you chose needs another look.');
    }
    if (response.status === 403) {
      // The API also refuses suspended and under-18 accounts, so only blame consent when it says so.
      const reply = await response.text().catch(() => '');
      if (reply.includes('orientation')) {
        throw new MeetingPreferenceApiError(
          'consent_needed',
          'Please agree to us storing your orientation first.',
        );
      }
      throw new MeetingPreferenceApiError(
        'not_allowed',
        'Your account cannot do that just now. If you think this is a mistake, please contact support.',
      );
    }
    throw new MeetingPreferenceApiError('unavailable', failure);
  }

  return {
    load: (memberToken) =>
      call(
        memberToken,
        { method: 'GET' },
        'We could not load your answers just now. Please try again shortly.',
      ),
    save: async (memberToken, preference) => {
      const saved = await call(
        memberToken,
        { method: 'PUT', body: JSON.stringify(preference) },
        'We could not save your answers just now. Please try again shortly.',
      );
      if (saved === null) {
        throw new MeetingPreferenceApiError(
          'unavailable',
          'We could not save your answers just now. Please try again shortly.',
        );
      }
      return saved;
    },
  };
}
