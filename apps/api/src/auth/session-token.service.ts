import { jwtVerify, SignJWT } from 'jose';
import { parseBase64Key } from '../crypto/env-key.js';

// The public local-development key in .env.example. Refused in production.
export const LOCAL_DEV_JWT_SECRET = 'ZGV2LW9ubHktand0LXNlY3JldC1ub3QtZm9yLXByb2Q=';

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const ISSUER = 'uk-dating-app';
const AUDIENCE = 'uk-dating-app-api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SessionToken {
  token: string;
  expiresAt: Date;
}

// Signed session tokens. The only claim that matters is `sub`, the member's id: no phone number,
// name or other personal data goes in a token. There is no refresh or revocation yet; a member
// who is suspended is stopped by the auth guard checking their status, not by the token.
export class SessionTokenService {
  private readonly key: Uint8Array;

  constructor(
    base64Key: string | undefined,
    nodeEnv: string | undefined = process.env.NODE_ENV,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.key = new Uint8Array(
      parseBase64Key('JWT_SECRET', base64Key, LOCAL_DEV_JWT_SECRET, nodeEnv),
    );
  }

  async issue(userId: string): Promise<SessionToken> {
    const issuedAt = Math.floor(this.now().getTime() / 1000);
    const expiresAtSeconds = issuedAt + SESSION_TTL_SECONDS;
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAtSeconds)
      .sign(this.key);
    return { token, expiresAt: new Date(expiresAtSeconds * 1000) };
  }

  // The member's id for a good token, or null for anything else (bad, tampered, expired, wrong
  // algorithm or not from us). Never throws and never reports why, so callers cannot leak it.
  async verify(token: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
        currentDate: this.now(),
        requiredClaims: ['sub', 'exp', 'iat'],
      });
      return typeof payload.sub === 'string' && UUID.test(payload.sub) ? payload.sub : null;
    } catch {
      return null;
    }
  }
}
