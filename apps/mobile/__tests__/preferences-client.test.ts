import { describe, expect, it, jest } from '@jest/globals';
import { DEFAULT_PREFERENCES, type Preferences } from '@uk-dating-app/shared';
import { PreferencesApiError, createPreferencesClient } from '../src/api/preferences-client';

const saved: Preferences = {
  ageMin: 25,
  ageMax: 40,
  distanceKm: 10,
  goals: ['long-term'],
  dealbreakers: ['no-shared-availability'],
};

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return {
    fetchImpl,
    client: createPreferencesClient({ baseUrl: 'http://api.test/', fetchImpl }),
  };
}

async function failureOf(promise: Promise<unknown>): Promise<PreferencesApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof PreferencesApiError) return caught;
  }
  throw new Error('expected a PreferencesApiError');
}

describe('createPreferencesClient', () => {
  it('loads preferences from GET /me/preferences under the member token', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(DEFAULT_PREFERENCES));

    await expect(client.load('member-token')).resolves.toEqual(DEFAULT_PREFERENCES);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me/preferences');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: 'Bearer member-token' });
  });

  it('sends the whole set with PUT /me/preferences and returns what was saved', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(saved));

    await expect(client.save('member-token', saved)).resolves.toEqual(saved);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me/preferences');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({
      Authorization: 'Bearer member-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual(saved);
  });

  it.each([
    [401, 'session_expired', 'Please sign in again.'],
    [400, 'invalid', 'Some of what you chose needs another look.'],
    [
      403,
      'not_allowed',
      'Your account cannot do that just now. If you think this is a mistake, please contact support.',
    ],
    [500, 'unavailable', 'We could not save your preferences just now. Please try again shortly.'],
  ])('turns a %i reply into a %s error with a plain message', async (status, kind, message) => {
    const { client } = clientReplying(new Response('{"detail":"secret"}', { status }));

    const failure = await failureOf(client.save('member-token', saved));
    expect(failure.kind).toBe(kind);
    expect(failure.message).toBe(message);
  });

  it('says so when the service cannot be reached', async () => {
    const { client } = clientReplying(new TypeError('network down'));

    const failure = await failureOf(client.load('member-token'));
    expect(failure.kind).toBe('unavailable');
    expect(failure.message).toBe(
      'We could not reach the service. Check your connection and try again.',
    );
  });
});
