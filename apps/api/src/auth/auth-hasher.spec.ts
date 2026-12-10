import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AuthHasher, LOCAL_DEV_AUTH_HASH_KEY } from './auth-hasher.js';

const newKey = () => randomBytes(32).toString('base64');

describe('AuthHasher', () => {
  const hasher = new AuthHasher(newKey(), 'test');

  it('gives the same hash for the same number, and a different one for another number', () => {
    expect(hasher.phoneHash('+447700900123')).toBe(hasher.phoneHash('+447700900123'));
    expect(hasher.phoneHash('+447700900123')).not.toBe(hasher.phoneHash('+447700900124'));
    expect(hasher.phoneHash('+447700900123')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not contain the phone number or the code', () => {
    const phone = hasher.phoneHash('+447700900123');
    expect(phone).not.toContain('7700900123');
    expect(hasher.codeHash(phone, '123456')).not.toContain('123456');
  });

  it('ties a code hash to its phone and to the code', () => {
    const phone = hasher.phoneHash('+447700900123');
    const other = hasher.phoneHash('+447700900124');
    const hash = hasher.codeHash(phone, '123456');

    expect(hasher.codeHash(phone, '123456')).toBe(hash);
    expect(hasher.codeHash(phone, '123457')).not.toBe(hash);
    expect(hasher.codeHash(other, '123456')).not.toBe(hash);
  });

  it('depends on the key', () => {
    const other = new AuthHasher(newKey(), 'test');
    expect(other.phoneHash('+447700900123')).not.toBe(hasher.phoneHash('+447700900123'));
  });

  it('needs a valid key and refuses the public development key in production', () => {
    expect(() => new AuthHasher(undefined, 'test')).toThrow(/AUTH_HASH_KEY is not set/);
    expect(() => new AuthHasher('too-short', 'test')).toThrow(/32 random bytes/);
    expect(() => new AuthHasher(LOCAL_DEV_AUTH_HASH_KEY, 'development')).not.toThrow();
    expect(() => new AuthHasher(LOCAL_DEV_AUTH_HASH_KEY, 'production')).toThrow(/production/);
  });

  it('uses the same development key as .env.example', () => {
    const example = readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8');
    expect(example).toContain(`AUTH_HASH_KEY=${LOCAL_DEV_AUTH_HASH_KEY}`);
  });
});
