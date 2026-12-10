import { jwtVerify, SignJWT } from 'jose';
import { parseBase64Key } from '../crypto/env-key.js';

// The public local-development key in .env.example. Refused in production.
export const LOCAL_DEV_SESSION_KEY = 'ZGV2LW9ubHktc2Vzc2lvbi1rZXktZm9yLWxvY2FsISE=';

export const MEMBER_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const SIGNUP_TOKEN_TTL_SECONDS = 30 * 60;

const ISSUER = 'uk-dating-app-api';
const ALGORITHM = 'HS256';

// A member token names a member. A sign-up token proves only that someone holds a phone number
// (known by its hash): there is no member row until the date of birth is checked. Routes that
// need a member must refuse sign-up tokens, which is why the two are never interchangeable.
export type SessionClaims =
  { scope: 'member'; userId: string } | { scope: 'signup'; phoneHash: string };

// Signs and checks session tokens (JWT, HS256). Tokens carry no personal data, only an id or hash.
export class SessionTokens {
  private readonly key: Uint8Array;

  constructor(
    base64Key: string | undefined,
    nodeEnv: string | undefined = process.env.NODE_ENV,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.key = new Uint8Array(
      parseBase64Key('SESSION_JWT_KEY', base64Key, LOCAL_DEV_SESSION_KEY, nodeEnv),
    );
  }

  issueMember(userId: string): Promise<string> {
    return this.sign('member', userId, MEMBER_TOKEN_TTL_SECONDS);
  }

  issueSignup(phoneHash: string): Promise<string> {
    return this.sign('signup', phoneHash, SIGNUP_TOKEN_TTL_SECONDS);
  }

  // Returns null for anything that is not a current token we signed: bad signature, wrong
  // algorithm, expired, wrong issuer or an unknown scope.
  async verify(token: string): Promise<SessionClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        currentDate: this.now(),
      });
      if (typeof payload.sub !== 'string' || payload.sub === '') return null;
      if (payload.scope === 'member') return { scope: 'member', userId: payload.sub };
      if (payload.scope === 'signup') return { scope: 'signup', phoneHash: payload.sub };
      return null;
    } catch {
      return null;
    }
  }

  private sign(
    scope: SessionClaims['scope'],
    subject: string,
    ttlSeconds: number,
  ): Promise<string> {
    const issuedAt = Math.floor(this.now().getTime() / 1000);
    return new SignJWT({ scope })
      .setProtectedHeader({ alg: ALGORITHM })
      .setIssuer(ISSUER)
      .setSubject(subject)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ttlSeconds)
      .sign(this.key);
  }
}
