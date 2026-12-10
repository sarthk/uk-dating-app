import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeJwt, SignJWT } from 'jose';
import {
  LOCAL_DEV_JWT_SECRET,
  SESSION_TTL_SECONDS,
  SessionTokenService,
} from './session-token.service.js';

const newKey = () => randomBytes(32).toString('base64');
const NOW = new Date('2026-12-10T09:00:00.000Z');
const USER_ID = randomUUID();

describe('SessionTokenService', () => {
  const key = newKey();
  const service = new SessionTokenService(key, 'test', () => NOW);

  it('issues a token that gives back the member id', async () => {
    const { token } = await service.issue(USER_ID);
    await expect(service.verify(token)).resolves.toBe(USER_ID);
  });

  it('lasts seven days and says when it ends', async () => {
    const { token, expiresAt } = await service.issue(USER_ID);

    expect(expiresAt.toISOString()).toBe('2026-12-17T09:00:00.000Z');
    expect(decodeJwt(token).exp).toBe(Math.floor(NOW.getTime() / 1000) + SESSION_TTL_SECONDS);

    const justBefore = new SessionTokenService(
      key,
      'test',
      () => new Date(expiresAt.getTime() - 1000),
    );
    await expect(justBefore.verify(token)).resolves.toBe(USER_ID);
    const atExpiry = new SessionTokenService(key, 'test', () => expiresAt);
    await expect(atExpiry.verify(token)).resolves.toBeNull();
  });

  it('carries only the member id and standard claims, no personal data', async () => {
    const { token } = await service.issue(USER_ID);
    expect(Object.keys(decodeJwt(token)).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'sub']);
  });

  it('rejects a token signed with a different key', async () => {
    const { token } = await new SessionTokenService(newKey(), 'test', () => NOW).issue(USER_ID);
    await expect(service.verify(token)).resolves.toBeNull();
  });

  it('rejects a tampered token', async () => {
    const { token } = await service.issue(USER_ID);
    const [header, payload, signature] = token.split('.') as [string, string, string];
    const forged = Buffer.from(JSON.stringify({ ...decodeJwt(token), sub: randomUUID() })).toString(
      'base64url',
    );

    await expect(service.verify(`${header}.${forged}.${signature}`)).resolves.toBeNull();
    await expect(
      service.verify(`${header}.${payload}.${signature.slice(0, -2)}AA`),
    ).resolves.toBeNull();
  });

  it('rejects an unsigned token and a token using a different algorithm', async () => {
    const claims = { iss: 'uk-dating-app', aud: 'uk-dating-app-api', sub: USER_ID };
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
      ...claims,
      iat: 1_800_000_000,
      exp: 4_000_000_000,
    })}.`;
    await expect(service.verify(unsigned)).resolves.toBeNull();

    const hs512 = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS512' })
      .setSubject(USER_ID)
      .setIssuer(claims.iss)
      .setAudience(claims.aud)
      .setIssuedAt(Math.floor(NOW.getTime() / 1000))
      .setExpirationTime(Math.floor(NOW.getTime() / 1000) + 60)
      .sign(Buffer.from(key, 'base64'));
    await expect(service.verify(hs512)).resolves.toBeNull();
  });

  it('rejects tokens for another issuer or audience, or without a proper member id', async () => {
    const sign = (claims: { iss: string; aud: string; sub?: string }) => {
      const jwt = new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(claims.iss)
        .setAudience(claims.aud)
        .setIssuedAt(Math.floor(NOW.getTime() / 1000))
        .setExpirationTime(Math.floor(NOW.getTime() / 1000) + 60);
      if (claims.sub !== undefined) jwt.setSubject(claims.sub);
      return jwt.sign(Buffer.from(key, 'base64'));
    };

    const good = { iss: 'uk-dating-app', aud: 'uk-dating-app-api', sub: USER_ID };
    await expect(service.verify(await sign(good))).resolves.toBe(USER_ID);
    await expect(service.verify(await sign({ ...good, iss: 'someone-else' }))).resolves.toBeNull();
    await expect(service.verify(await sign({ ...good, aud: 'someone-else' }))).resolves.toBeNull();
    await expect(service.verify(await sign({ ...good, sub: 'not-a-uuid' }))).resolves.toBeNull();
    await expect(service.verify(await sign({ iss: good.iss, aud: good.aud }))).resolves.toBeNull();
  });

  it('returns null, never throws, for rubbish', async () => {
    for (const rubbish of ['', 'abc', 'a.b.c', '....', 'Bearer x', 'x'.repeat(10_000)]) {
      await expect(service.verify(rubbish)).resolves.toBeNull();
    }
  });

  it('needs a valid key and refuses the public development key in production', () => {
    expect(() => new SessionTokenService(undefined, 'test')).toThrow(/JWT_SECRET is not set/);
    expect(() => new SessionTokenService('too-short', 'test')).toThrow(/32 random bytes/);
    expect(() => new SessionTokenService(LOCAL_DEV_JWT_SECRET, 'development')).not.toThrow();
    expect(() => new SessionTokenService(LOCAL_DEV_JWT_SECRET, 'production')).toThrow(/production/);
  });

  it('uses the same development key as .env.example', () => {
    const example = readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8');
    expect(example).toContain(`JWT_SECRET=${LOCAL_DEV_JWT_SECRET}`);
  });
});
