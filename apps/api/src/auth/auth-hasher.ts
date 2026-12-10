import { createHmac } from 'node:crypto';
import { parseBase64Key } from '../crypto/env-key.js';

// The public local-development key in .env.example. Refused in production.
export const LOCAL_DEV_AUTH_HASH_KEY = 'ZGV2LW9ubHktYXV0aC1rZXktbm90LWZvci1wcm9kISE=';

// Keyed hashes for sign-in. Phone numbers are never stored, only their hash, and one-time codes
// are stored only as a hash tied to the phone hash. The prefixes keep the two uses separate.
export class AuthHasher {
  private readonly key: Buffer;

  constructor(base64Key: string | undefined, nodeEnv: string | undefined = process.env.NODE_ENV) {
    this.key = parseBase64Key('AUTH_HASH_KEY', base64Key, LOCAL_DEV_AUTH_HASH_KEY, nodeEnv);
  }

  // `e164` is a normalised phone number such as +447700900123.
  phoneHash(e164: string): string {
    return this.mac(`phone:${e164}`);
  }

  codeHash(phoneHash: string, code: string): string {
    return this.mac(`otp:${phoneHash}:${code}`);
  }

  private mac(message: string): string {
    return createHmac('sha256', this.key).update(message).digest('hex');
  }
}
