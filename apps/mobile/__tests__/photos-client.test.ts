import { describe, expect, it, jest } from '@jest/globals';
import { PhotosApiError, createPhotosClient } from '../src/api/photos-client';

const uploaded = { id: 'photo-1', position: 2, moderationStatus: 'pending' };

function clientReplying(response: Response | Error) {
  const fetchImpl = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  return { fetchImpl, client: createPhotosClient({ baseUrl: 'http://api.test/', fetchImpl }) };
}

async function failureOf(promise: Promise<unknown>): Promise<PhotosApiError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof PhotosApiError) return caught;
  }
  throw new Error('expected a PhotosApiError');
}

describe('createPhotosClient', () => {
  it('posts the image itself to /photos under the member token', async () => {
    const { client, fetchImpl } = clientReplying(Response.json(uploaded, { status: 201 }));
    const photo = new Blob(['image-bytes']);

    await expect(client.upload('member-token', photo)).resolves.toEqual(uploaded);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/photos');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(photo);
    expect(init.headers).toEqual({
      Authorization: 'Bearer member-token',
      'Content-Type': 'application/octet-stream',
    });
  });

  it.each([
    [400, 'unreadable', /could not read that photo/],
    [401, 'session_expired', /sign in again/],
    [403, 'not_allowed', /cannot do that just now/],
    [409, 'full', /already have 6 photos/],
    [413, 'too_big', /under 5 MB/],
    [415, 'unsupported', /JPEG, PNG or WebP/],
    [500, 'unavailable', /try again shortly/],
  ])('turns a %i response into a member-safe message', async (status, kind, message) => {
    const { client } = clientReplying(new Response('secret server detail', { status }));

    const error = await failureOf(client.upload('t', new Blob(['x'])));
    expect(error.kind).toBe(kind);
    expect(error.message).toMatch(message);
    expect(error.message).not.toContain('secret');
  });

  it('says so when the service cannot be reached', async () => {
    const { client } = clientReplying(new Error('network down'));

    const error = await failureOf(client.upload('t', new Blob(['x'])));
    expect(error.kind).toBe('unavailable');
    expect(error.message).toMatch(/Check your connection/);
  });
});
