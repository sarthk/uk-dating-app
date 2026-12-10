import { createHash, timingSafeEqual } from 'node:crypto';
import { parseBase64Key } from '../crypto/env-key.js';

// The public local-development secret in .env.example. Refused in production.
export const LOCAL_DEV_VENDOR_SECRET = 'ZGV2LW9ubHktdmVuZG9yLXNlY3JldC1sb2NhbCEhISE=';

// The shared secret the face-check vendor sends with each result, so nobody else can mark a
// member verified. Compared in constant time on hashes of both sides, so neither the length nor
// the content of the secret leaks through timing.
export class VendorSecret {
  private readonly digest: Buffer;

  constructor(
    base64Secret: string | undefined,
    nodeEnv: string | undefined = process.env.NODE_ENV,
  ) {
    const key = parseBase64Key(
      'VERIFICATION_VENDOR_SECRET',
      base64Secret,
      LOCAL_DEV_VENDOR_SECRET,
      nodeEnv,
    );
    // The vendor sends the secret in its base64 text form, so that is what gets compared.
    this.digest = sha256(Buffer.from(key.toString('base64'), 'utf8'));
  }

  matches(presented: string | string[] | undefined): boolean {
    if (typeof presented !== 'string' || presented === '') return false;
    return timingSafeEqual(this.digest, sha256(Buffer.from(presented, 'utf8')));
  }
}

function sha256(value: Buffer): Buffer {
  return createHash('sha256').update(value).digest();
}
