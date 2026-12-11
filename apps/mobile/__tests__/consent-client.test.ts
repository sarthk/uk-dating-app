import { describe, expect, it, jest } from '@jest/globals';
import { CONSENT_WORDING_VERSION } from '@uk-dating-app/shared';
import { ConsentApiError, createConsentClient } from '../src/api/consent-client';

const choices = { gender: false, orientation: true, faceCheck: true };
const state = {
  wordingVersion: CONSENT_WORDING_VERSION,
  gender: false,
  orientation: true,
  face_check: true,
};

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return { fetchImpl, client: createConsentClient({ baseUrl: 'http://api.test/', fetchImpl }) };
}

async function failureOf(promise: Promise<unknown>): Promise<ConsentApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof ConsentApiError) return caught;
  }
  throw new Error('expected a ConsentApiError');
}

describe('createConsentClient', () => {
  it('loads the choices that count now under the member token, using the app names', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(state, { status: 200 }));

    await expect(client.load('member-token')).resolves.toEqual(choices);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/consents');
    expect(init.headers).toEqual({ Authorization: 'Bearer member-token' });
  });

  it('reports an expired session, an unavailable service and a lost connection when loading', async () => {
    const expired = clientReplying(new Response(null, { status: 401 }));
    expect((await failureOf(expired.client.load('t'))).kind).toBe('session_expired');
    const broken = clientReplying(new Response(null, { status: 500 }));
    expect((await failureOf(broken.client.load('t'))).kind).toBe('unavailable');
    const offline = clientReplying(new Error('offline'));
    expect((await failureOf(offline.client.load('t'))).kind).toBe('unavailable');
  });

  it('sends every choice with the wording version the member saw, under the member token', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(state, { status: 200 }));

    await expect(client.save('member-token', choices)).resolves.toEqual(state);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/consents');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({
      Authorization: 'Bearer member-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      wordingVersion: CONSENT_WORDING_VERSION,
      gender: false,
      orientation: true,
      face_check: true,
    });
  });

  it('maps an expired sign-in', async () => {
    const { client } = clientReplying(new Response(null, { status: 401 }));
    expect((await failureOf(client.save('t', choices))).kind).toBe('session_expired');
  });

  it('maps changed wording', async () => {
    const { client } = clientReplying(new Response(null, { status: 409 }));
    expect((await failureOf(client.save('t', choices))).kind).toBe('wording_changed');
  });

  it('shows a fixed message when the service fails, never the response body', async () => {
    const { client } = clientReplying(new Response('stack trace', { status: 500 }));
    const error = await failureOf(client.save('t', choices));
    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain('stack trace');
  });

  it('reports a network failure without repeating anything sent', async () => {
    const { client } = clientReplying(new Error('connect ECONNREFUSED'));
    const error = await failureOf(client.save('t', choices));
    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain('ECONNREFUSED');
  });
});
