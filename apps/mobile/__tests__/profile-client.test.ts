import { describe, expect, it, jest } from '@jest/globals';
import type { MeResponse } from '@uk-dating-app/shared';
import { ProfileApiError, createProfileClient } from '../src/api/profile-client';

const me: MeResponse = {
  id: 'member-1',
  status: 'verified',
  profile: {
    displayName: 'Sam',
    bio: null,
    goal: 'long-term',
    prompts: [],
    interests: [],
    availability: [],
    visibility: { gender: 'only_me', orientation: 'only_me' },
    gender: null,
    orientation: null,
  },
};

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return { fetchImpl, client: createProfileClient({ baseUrl: 'http://api.test/', fetchImpl }) };
}

async function failureOf(promise: Promise<unknown>): Promise<ProfileApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof ProfileApiError) return caught;
  }
  throw new Error('expected a ProfileApiError');
}

describe('createProfileClient', () => {
  it('loads the profile from GET /me under the member token', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(me, { status: 200 }));

    await expect(client.load('member-token')).resolves.toEqual(me);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: 'Bearer member-token' });
  });

  it('sends only the changes with PATCH /me and returns the saved profile', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(me, { status: 200 }));

    await expect(client.save('member-token', { bio: 'Hello' })).resolves.toEqual(me);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/me');
    expect(init.method).toBe('PATCH');
    expect(init.headers).toEqual({
      Authorization: 'Bearer member-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({ bio: 'Hello' });
  });

  it.each([
    [401, 'session_expired'],
    [400, 'invalid'],
    [422, 'incomplete'],
    [500, 'unavailable'],
  ] as const)('maps a %i reply to %s when saving', async (status, kind) => {
    const { client } = clientReplying(new Response(null, { status }));
    expect((await failureOf(client.save('t', { bio: 'x' }))).kind).toBe(kind);
  });

  it('blames consent for a 403 only when the save sent gender or orientation', async () => {
    for (const changes of [{ gender: 'woman' }, { orientation: null }] as const) {
      const { client } = clientReplying(new Response(null, { status: 403 }));
      expect((await failureOf(client.save('t', changes))).kind).toBe('consent_needed');
    }
  });

  it('gives an honest message for a 403 on other saves and on loading', async () => {
    const saving = clientReplying(new Response(null, { status: 403 }));
    const saveFailure = await failureOf(saving.client.save('t', { bio: 'x' }));
    expect(saveFailure.kind).toBe('not_allowed');
    expect(saveFailure.message).not.toMatch(/agree/);
    const loading = clientReplying(new Response(null, { status: 403 }));
    expect((await failureOf(loading.client.load('t'))).kind).toBe('not_allowed');
  });

  it('reports an expired session, an unavailable service and a lost connection when loading', async () => {
    const expired = clientReplying(new Response(null, { status: 401 }));
    expect((await failureOf(expired.client.load('t'))).kind).toBe('session_expired');
    const broken = clientReplying(new Response(null, { status: 500 }));
    expect((await failureOf(broken.client.load('t'))).kind).toBe('unavailable');
    const offline = clientReplying(new Error('offline'));
    expect((await failureOf(offline.client.load('t'))).kind).toBe('unavailable');
  });

  it('never repeats what the service said in its messages', async () => {
    const { client } = clientReplying(
      Response.json({ message: 'secret detail 07700 900123' }, { status: 400 }),
    );
    expect((await failureOf(client.save('t', { bio: 'x' }))).message).not.toContain('07700');
  });
});
