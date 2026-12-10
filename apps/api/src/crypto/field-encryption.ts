import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Field encryption for special category data (gender, orientation, verification result).
// Layout of the stored bytes: version (1) | IV (12) | GCM tag (16) | ciphertext.
// The version byte lets keys be rotated later; a KMS-backed provider can replace the env one.

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

// The throwaway key in .env.example. It is public, so it is refused in production.
export const LOCAL_DEV_KEY = 'ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZCE=';

export interface FieldKeyProvider {
  readonly currentVersion: number;
  keyFor(version: number): Buffer;
}

export class FieldDecryptionError extends Error {
  constructor() {
    // Deliberately generic: never include the stored bytes or any plaintext.
    super('Could not decrypt field');
    this.name = 'FieldDecryptionError';
  }
}

export class EnvFieldKeyProvider implements FieldKeyProvider {
  readonly currentVersion = 1;
  private readonly key: Buffer;

  constructor(base64Key: string | undefined, nodeEnv: string | undefined = process.env.NODE_ENV) {
    if (!base64Key) {
      throw new Error(
        'FIELD_ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32',
      );
    }
    const key = Buffer.from(base64Key.trim(), 'base64');
    if (key.length !== KEY_BYTES || key.toString('base64') !== base64Key.trim()) {
      throw new Error('FIELD_ENCRYPTION_KEY must be 32 random bytes, base64 encoded.');
    }
    if (nodeEnv === 'production' && base64Key.trim() === LOCAL_DEV_KEY) {
      throw new Error('The local development FIELD_ENCRYPTION_KEY must not be used in production.');
    }
    this.key = key;
  }

  keyFor(version: number): Buffer {
    if (version !== this.currentVersion) {
      throw new Error(`No encryption key for version ${version}.`);
    }
    return this.key;
  }
}

// `context` ties a value to where it is stored (for example "profile_private.gender:<user id>"),
// so ciphertext copied to another row or column fails to decrypt.
export function encryptField(
  provider: FieldKeyProvider,
  plaintext: string,
  context: string,
): Buffer {
  const version = provider.currentVersion;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', provider.keyFor(version), iv);
  cipher.setAAD(additionalData(version, context));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), encrypted]);
}

export function decryptField(provider: FieldKeyProvider, stored: Buffer, context: string): string {
  if (stored.length < HEADER_BYTES) {
    throw new FieldDecryptionError();
  }
  try {
    const version = stored[0] as number;
    const iv = stored.subarray(1, 1 + IV_BYTES);
    const tag = stored.subarray(1 + IV_BYTES, HEADER_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', provider.keyFor(version), iv);
    decipher.setAAD(additionalData(version, context));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(stored.subarray(HEADER_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new FieldDecryptionError();
  }
}

function additionalData(version: number, context: string): Buffer {
  return Buffer.concat([Buffer.from([version]), Buffer.from(context, 'utf8')]);
}
