import { describe, expect, it, jest } from '@jest/globals';
import {
  DailyMatchesApiError,
  createDailyMatchesClient,
  type DailyMatches,
} from '../src/api/daily-matches-client';

const today: DailyMatches = {
  date: '2026-12-11',
  matches: [
    {
      id: 'u1',
      displayName: 'Sam',
      age: 31,
      bio: null,
      goal: 'relationship',
      interests: ['hiking'],
      photos: [],
      reason: 'You both love hiking.',
    },
  ],
};

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return {
    fetchImpl,
    client: createDailyMatchesClient({ baseUrl: 'http://api.test/', fetchImpl }),
  };
}

async function failureOf(promise: Promise<unknown>): Promise<DailyMatchesApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof DailyMatchesApiError) return caught;
  }
  throw new Error('expected a DailyMatchesApiError');
}

describe('createDailyMatchesClient', () => {
  it("loads today's batch from GET /matches/daily under the member token", async () => {
    const { client, fetchImpl } = clientReplying(Response.json(today));

    await expect(client.today('member-token')).resolves.toEqual(today);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/matches/daily');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: 'Bearer member-token' });
  });

  it('says the session has expired on 401', async () => {
    const { client } = clientReplying(new Response('{"secret":"x"}', { status: 401 }));
    const failure = await failureOf(client.today('t'));
    expect(failure.kind).toBe('session_expired');
    expect(failure.message).not.toContain('secret');
  });

  it('says the account is not allowed on 403', async () => {
    const { client } = clientReplying(new Response('no', { status: 403 }));
    expect((await failureOf(client.today('t'))).kind).toBe('not_allowed');
  });

  it('gives a friendly message when the server fails', async () => {
    const { client } = clientReplying(new Response('boom', { status: 500 }));
    const failure = await failureOf(client.today('t'));
    expect(failure.kind).toBe('unavailable');
    expect(failure.message).not.toContain('boom');
  });

  it('gives a friendly message when the network is down', async () => {
    const { client } = clientReplying(new Error('ECONNREFUSED'));
    const failure = await failureOf(client.today('t'));
    expect(failure.kind).toBe('unavailable');
    expect(failure.message).toContain('Check your connection');
    expect(failure.message).not.toContain('ECONNREFUSED');
  });
});
