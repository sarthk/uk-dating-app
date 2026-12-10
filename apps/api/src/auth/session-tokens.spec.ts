import { randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import {
  LOCAL_DEV_SESSION_KEY,
  MEMBER_TOKEN_TTL_SECONDS,
  SIGNUP_TOKEN_TTL_SECONDS,
  SessionTokens,
} from './session-tokens.js';

const NOW = new Date('2026-12-10T09:00:00.000Z');
const USER_ID = '6f0f2b1e-8b0a-4a52-9d77-0a7f4b1b2c3d';
const PHONE_HASH = 'a'.repeat(64);
const newKey = (): string => randomBytes(32).toString('base64');

describe('SessionTokens', () => {
  const key = newKey();
  let now = NOW;
  const tokens = new SessionTokens(key, 'test', () => now);

  beforeEach(() => {
    now = NOW;
  });

  it('round-trips a member token', async () => {
    const token = await tokens.issueMember(USER_ID);

    expect(await tokens.verify(token)).toEqual({ scope: 'member', userId: USER_ID });
  });

  it('round-trips a sign-up token as a different scope', async () => {
    const token = await tokens.issueSignup(PHONE_HASH);

    expect(await tokens.verify(token)).toEqual({ scope: 'signup', phoneHash: PHONE_HASH });
  });

  it('holds no personal data, only the id or hash', async () => {
    const token = await tokens.issueMember(USER_ID);
    const payload = JSON.parse(Buffer.from(token.split('.')[1] as string, 'base64url').toString());

    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'iss', 'scope', 'sub']);
  });

  it('expires member tokens after their lifetime, and signup tokens sooner', async () => {
    const member = await tokens.issueMember(USER_ID);
    const signup = await tokens.issueSignup(PHONE_HASH);

    now = new Date(NOW.getTime() + (SIGNUP_TOKEN_TTL_SECONDS - 1) * 1000);
    expect(await tokens.verify(signup)).not.toBeNull();
    now = new Date(NOW.getTime() + SIGNUP_TOKEN_TTL_SECONDS * 1000);
    expect(await tokens.verify(signup)).toBeNull();

    now = new Date(NOW.getTime() + (MEMBER_TOKEN_TTL_SECONDS - 1) * 1000);
    expect(await tokens.verify(member)).not.toBeNull();
    now = new Date(NOW.getTime() + MEMBER_TOKEN_TTL_SECONDS * 1000);
    expect(await tokens.verify(member)).toBeNull();
  });

  it('rejects a token signed with another key', async () => {
    const other = new SessionTokens(newKey(), 'test', () => now);

    expect(await tokens.verify(await other.issueMember(USER_ID))).toBeNull();
  });

  it('rejects a tampered payload', async () => {
    const [header, , signature] = (await tokens.issueMember(USER_ID)).split('.');
    const forged = Buffer.from(
      JSON.stringify({ scope: 'member', sub: 'someone-else', iss: 'uk-dating-app-api' }),
    ).toString('base64url');

    expect(await tokens.verify(`${header}.${forged}.${signature}`)).toBeNull();
  });

  it('rejects an unsigned token ("alg": "none")', async () => {
    const encode = (value: object): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const exp = Math.floor(NOW.getTime() / 1000) + 600;
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ scope: 'member', sub: USER_ID, iss: 'uk-dating-app-api', exp })}.`;

    expect(await tokens.verify(unsigned)).toBeNull();
  });

  it('rejects a token with another algorithm, the wrong issuer or an unknown scope', async () => {
    const secret = new Uint8Array(Buffer.from(key, 'base64'));
    const exp = Math.floor(NOW.getTime() / 1000) + 600;
    const make = (alg: string, issuer: string, scope: string): Promise<string> =>
      new SignJWT({ scope })
        .setProtectedHeader({ alg })
        .setIssuer(issuer)
        .setSubject(USER_ID)
        .setExpirationTime(exp)
        .sign(secret);

    expect(await tokens.verify(await make('HS256', 'uk-dating-app-api', 'member'))).not.toBeNull();
    expect(await tokens.verify(await make('HS512', 'uk-dating-app-api', 'member'))).toBeNull();
    expect(await tokens.verify(await make('HS256', 'someone-else', 'member'))).toBeNull();
    expect(await tokens.verify(await make('HS256', 'uk-dating-app-api', 'admin'))).toBeNull();
  });

  it.each(['', 'not-a-token', 'a.b.c', 'Bearer abc'])('rejects garbage: %j', async (garbage) => {
    expect(await tokens.verify(garbage)).toBeNull();
  });

  it('refuses a missing key, a short key, and the public dev key in production', () => {
    expect(() => new SessionTokens(undefined, 'test')).toThrow(/SESSION_JWT_KEY is not set/);
    expect(() => new SessionTokens('c2hvcnQ=', 'test')).toThrow(/32 random bytes/);
    expect(() => new SessionTokens(LOCAL_DEV_SESSION_KEY, 'production')).toThrow(/production/);
    expect(() => new SessionTokens(LOCAL_DEV_SESSION_KEY, 'development')).not.toThrow();
  });
});
