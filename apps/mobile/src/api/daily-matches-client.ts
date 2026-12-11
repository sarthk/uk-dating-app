import { getApiBaseUrl } from './auth-client';

export type DailyMatchesApiErrorKind = 'session_expired' | 'not_allowed' | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class DailyMatchesApiError extends Error {
  constructor(
    readonly kind: DailyMatchesApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'DailyMatchesApiError';
  }
}

export interface DailyMatchCard {
  id: string;
  displayName: string;
  age: number;
  bio: string | null;
  goal: string;
  interests: string[];
  photos: string[];
  reason: string;
}

export interface DailyMatches {
  date: string;
  matches: DailyMatchCard[];
}

export interface DailyMatchesClient {
  // Today's picks for the signed-in member, each with the reason we chose them.
  today(memberToken: string): Promise<DailyMatches>;
}

interface DailyMatchesClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const OFFLINE = 'We could not reach the service. Check your connection and try again.';
const FAILED = 'We could not load today’s matches just now. Please try again shortly.';

export function createDailyMatchesClient(
  options: DailyMatchesClientOptions = {},
): DailyMatchesClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async today(memberToken) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/matches/daily`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${memberToken}` },
        });
      } catch {
        throw new DailyMatchesApiError('unavailable', OFFLINE);
      }
      if (response.status === 200) return (await response.json()) as DailyMatches;
      if (response.status === 401) {
        throw new DailyMatchesApiError('session_expired', 'Please sign in again.');
      }
      if (response.status === 403) {
        throw new DailyMatchesApiError(
          'not_allowed',
          'Your account cannot see matches just now. If you think this is a mistake, please contact support.',
        );
      }
      throw new DailyMatchesApiError('unavailable', FAILED);
    },
  };
}
