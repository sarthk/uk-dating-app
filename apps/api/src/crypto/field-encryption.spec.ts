import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  decryptField,
  EnvFieldKeyProvider,
  encryptField,
  FieldDecryptionError,
  LOCAL_DEV_KEY,
} from './field-encryption.js';

const newKey = () => randomBytes(32).toString('base64');
const provider = new EnvFieldKeyProvider(newKey(), 'test');
const context = 'profile_private.gender:user-1';

describe('encryptField and decryptField', () => {
  it('round-trips text, including non-ASCII self-descriptions', () => {
    for (const value of ['woman', 'non-binary', 'trans woman', 'bisexual', 'Zoë 🌈', '']) {
      expect(decryptField(provider, encryptField(provider, value, context), context)).toBe(value);
    }
  });

  it('does not leave the plaintext in the stored bytes', () => {
    const stored = encryptField(provider, 'bisexual', context);
    expect(stored.toString('utf8')).not.toContain('bisexual');
    expect(stored.toString('hex')).not.toContain(Buffer.from('bisexual').toString('hex'));
  });

  it('gives different bytes each time for the same value', () => {
    const first = encryptField(provider, 'woman', context);
    const second = encryptField(provider, 'woman', context);
    expect(first.equals(second)).toBe(false);
  });

  it('refuses ciphertext moved to another row or column', () => {
    const stored = encryptField(provider, 'woman', 'profile_private.gender:user-1');
    expect(() => decryptField(provider, stored, 'profile_private.gender:user-2')).toThrow(
      FieldDecryptionError,
    );
    expect(() => decryptField(provider, stored, 'profile_private.orientation:user-1')).toThrow(
      FieldDecryptionError,
    );
  });

  it('refuses tampered, truncated and wrong-key data', () => {
    const stored = encryptField(provider, 'woman', context);
    const tampered = Buffer.from(stored);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] as number) ^ 1;

    expect(() => decryptField(provider, tampered, context)).toThrow(FieldDecryptionError);
    expect(() => decryptField(provider, stored.subarray(0, 10), context)).toThrow(
      FieldDecryptionError,
    );
    const otherKey = new EnvFieldKeyProvider(newKey(), 'test');
    expect(() => decryptField(otherKey, stored, context)).toThrow(FieldDecryptionError);
  });

  it('refuses data written with an unknown key version', () => {
    const stored = Buffer.from(encryptField(provider, 'woman', context));
    stored[0] = 9;
    expect(() => decryptField(provider, stored, context)).toThrow(FieldDecryptionError);
  });

  it('never puts the plaintext or the stored bytes in an error message', () => {
    const stored = encryptField(provider, 'secret-value', context);
    try {
      decryptField(provider, stored, 'another-context');
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('secret-value');
      expect(String(error)).not.toContain(stored.toString('base64'));
    }
  });
});

describe('EnvFieldKeyProvider', () => {
  it('needs a key', () => {
    expect(() => new EnvFieldKeyProvider(undefined, 'test')).toThrow(/not set/);
    expect(() => new EnvFieldKeyProvider('', 'test')).toThrow(/not set/);
  });

  it('needs exactly 32 bytes of base64', () => {
    expect(() => new EnvFieldKeyProvider(randomBytes(16).toString('base64'), 'test')).toThrow(
      /32 random bytes/,
    );
    expect(() => new EnvFieldKeyProvider('not base64 at all!', 'test')).toThrow(/32 random bytes/);
  });

  it('allows the local development key outside production only', () => {
    expect(() => new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'development')).not.toThrow();
    expect(() => new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'test')).not.toThrow();
    expect(() => new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'production')).toThrow(/production/);
    expect(() => new EnvFieldKeyProvider(newKey(), 'production')).not.toThrow();
  });

  it('uses the same local development key as .env.example', () => {
    const example = readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8');
    expect(example).toContain(`FIELD_ENCRYPTION_KEY=${LOCAL_DEV_KEY}`);
  });
});
