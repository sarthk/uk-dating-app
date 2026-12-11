import { describe, expect, it, jest } from '@jest/globals';
import { createVerificationClient, VerificationApiError } from '../src/api/verification-client';

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return {
    fetchImpl,
    client: createVerificationClient({ baseUrl: 'http://api.test/', fetchImpl }),
  };
}

async function failureOf(promise: Promise<unknown>): Promise<VerificationApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof VerificationApiError) return caught;
  }
  throw new Error('expected a VerificationApiError');
}

describe('createVerificationClient', () => {
  it('starts a session with the member token and no body', async () => {
    const body = { sessionUrl: 'https://vendor.test/s/1', expiresInSeconds: 900 };
    const { client, fetchImpl } = clientReplying(Response.json(body, { status: 201 }));

    await expect(client.startSession('member-token')).resolves.toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith('http://api.test/verification/session', {
      method: 'POST',
      headers: { Authorization: 'Bearer member-token' },
    });
  });

  it('maps an expired sign-in', async () => {
    const { client } = clientReplying(new Response(null, { status: 401 }));
    expect((await failureOf(client.startSession('t'))).kind).toBe('session_expired');
  });

  it('maps a missing consent', async () => {
    const { client } = clientReplying(new Response(null, { status: 403 }));
    const error = await failureOf(client.startSession('t'));
    expect(error.kind).toBe('consent_required');
    expect(error.message).toMatch(/permission/);
  });

  it('maps an already verified member', async () => {
    const { client } = clientReplying(new Response(null, { status: 409 }));
    const error = await failureOf(client.startSession('t'));
    expect(error.kind).toBe('already_verified');
    expect(error.message).toBe('You have already passed your face check.');
  });

  it('maps rate limiting and keeps Retry-After', async () => {
    const { client } = clientReplying(
      new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
    );
    const error = await failureOf(client.startSession('t'));
    expect(error.kind).toBe('rate_limited');
    expect(error.retryAfterSeconds).toBe(120);
  });

  it('shows a fixed message when the service fails, never the response body', async () => {
    const { client } = clientReplying(new Response('vendor stack trace', { status: 503 }));
    const error = await failureOf(client.startSession('t'));
    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain('vendor');
  });

  it('reports a network failure without echoing the cause', async () => {
    const { client } = clientReplying(new Error('connect ECONNREFUSED secret-host'));
    const error = await failureOf(client.startSession('t'));
    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain('secret-host');
  });
});
