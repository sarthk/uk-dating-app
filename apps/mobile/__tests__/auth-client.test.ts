import { describe, expect, it, jest } from '@jest/globals';
import { AuthApiError, createAuthClient } from '../src/api/auth-client';

function reply(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function clientWith(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) {
      throw response;
    }
    return response;
  });
  const client = createAuthClient({ baseUrl: 'https://api.example.test/', fetchImpl });
  return { client, fetchImpl };
}

function firstCall(fetchImpl: { mock: { calls: unknown[][] } }): [string, RequestInit | undefined] {
  const call = fetchImpl.mock.calls[0];
  if (call === undefined) {
    throw new Error('fetch was not called');
  }
  return [String(call[0]), call[1] as RequestInit | undefined];
}

async function failureOf(promise: Promise<unknown>): Promise<AuthApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AuthApiError);
    return error as AuthApiError;
  }
  throw new Error('expected the call to fail');
}

describe('auth client: requestCode', () => {
  it('sends the number in E.164 form and returns the expiry', async () => {
    const { client, fetchImpl } = clientWith(reply(202, { expiresInSeconds: 600 }));

    await expect(client.requestCode('07700 900123')).resolves.toEqual({ expiresInSeconds: 600 });

    const [url, init] = firstCall(fetchImpl);
    expect(url).toBe('https://api.example.test/auth/otp');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ phone: '+447700900123' });
  });

  it('refuses a number that is not a UK mobile without calling the API', async () => {
    const { client, fetchImpl } = clientWith(reply(202));

    const error = await failureOf(client.requestCode('020 7946 0000'));

    expect(error.kind).toBe('invalid_phone');
    expect(error.message).toBe('Enter a UK mobile number, for example 07700 900123.');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports too many requests with the wait time', async () => {
    const { client } = clientWith(reply(429, {}, { 'Retry-After': '120' }));

    const error = await failureOf(client.requestCode('07700 900123'));

    expect(error.kind).toBe('rate_limited');
    expect(error.retryAfterSeconds).toBe(120);
  });

  it('reports a server fault or a lost connection as unavailable, without echoing the number', async () => {
    for (const outcome of [reply(503), new TypeError('Network request failed 07700900123')]) {
      const { client } = clientWith(outcome);
      const error = await failureOf(client.requestCode('07700 900123'));
      expect(error.kind).toBe('unavailable');
      expect(error.message).not.toMatch(/7700|900123/);
    }
  });
});

describe('auth client: verifyCode', () => {
  it('returns the outcome and token for a correct code', async () => {
    const answer = { outcome: 'signup', token: 'tok', expiresInSeconds: 1800 };
    const { client, fetchImpl } = clientWith(reply(200, answer));

    await expect(client.verifyCode('07700 900123', '123456')).resolves.toEqual(answer);

    const [url, init] = firstCall(fetchImpl);
    expect(url).toBe('https://api.example.test/auth/verify');
    expect(JSON.parse(String(init?.body))).toEqual({ phone: '+447700900123', code: '123456' });
  });

  it('rejects a code that is not 6 digits without calling the API', async () => {
    const { client, fetchImpl } = clientWith(reply(200));

    const error = await failureOf(client.verifyCode('07700 900123', '12 34'));

    expect(error.kind).toBe('invalid_code');
    expect(error.message).toBe('Enter the 6-digit code from your text message.');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('gives one message for a wrong, expired or used code', async () => {
    const { client } = clientWith(reply(401));

    const error = await failureOf(client.verifyCode('07700 900123', '123456'));

    expect(error.kind).toBe('wrong_code');
    expect(error.message).toBe('That code is not right or has expired. Please try again.');
  });

  it('reports too many requests', async () => {
    const { client } = clientWith(reply(429));

    const error = await failureOf(client.verifyCode('07700 900123', '123456'));

    expect(error.kind).toBe('rate_limited');
    expect(error.retryAfterSeconds).toBeUndefined();
  });
});
