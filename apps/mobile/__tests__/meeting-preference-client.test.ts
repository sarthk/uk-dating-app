import { describe, expect, it, jest } from '@jest/globals';
import type { MeetingPreference } from '@uk-dating-app/shared';
import {
  MeetingPreferenceApiError,
  createMeetingPreferenceClient,
} from '../src/api/meeting-preference-client';

const saved: MeetingPreference = { category: 'woman', wantToMeet: ['man', 'non-binary'] };

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return {
    fetchImpl,
    client: createMeetingPreferenceClient({ baseUrl: 'http://api.test/', fetchImpl }),
  };
}

async function failureOf(promise: Promise<unknown>): Promise<MeetingPreferenceApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof MeetingPreferenceApiError) return caught;
  }
  throw new Error('expected a MeetingPreferenceApiError');
}

describe('createMeetingPreferenceClient', () => {
  it('loads the answers from GET /me/meeting-preference under the member token', async () => {
    const { client, fetchImpl } = clientReplying(Response.json({ meetingPreference: saved }));

    await expect(client.load('member-token')).resolves.toEqual(saved);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me/meeting-preference');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: 'Bearer member-token' });
  });

  it('returns null when the member has not answered yet', async () => {
    const { client } = clientReplying(Response.json({ meetingPreference: null }));

    await expect(client.load('member-token')).resolves.toBeNull();
  });

  it('sends both answers with PUT and returns what was saved', async () => {
    const { client, fetchImpl } = clientReplying(Response.json({ meetingPreference: saved }));

    await expect(client.save('member-token', saved)).resolves.toEqual(saved);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me/meeting-preference');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({
      Authorization: 'Bearer member-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual(saved);
  });

  it('asks for consent when the API says orientation consent is missing', async () => {
    const { client } = clientReplying(
      Response.json(
        { message: 'Please agree to us storing your orientation first.' },
        { status: 403 },
      ),
    );

    const failure = await failureOf(client.save('member-token', saved));
    expect(failure.kind).toBe('consent_needed');
    expect(failure.message).toBe('Please agree to us storing your orientation first.');
  });

  it.each([
    [401, 'session_expired', 'Please sign in again.'],
    [400, 'invalid', 'Some of what you chose needs another look.'],
    [
      403,
      'not_allowed',
      'Your account cannot do that just now. If you think this is a mistake, please contact support.',
    ],
    [500, 'unavailable', 'We could not save your answers just now. Please try again shortly.'],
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
