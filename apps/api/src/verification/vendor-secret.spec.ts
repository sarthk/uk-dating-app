import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LOCAL_DEV_VENDOR_SECRET, VendorSecret } from './vendor-secret.js';

const secretText = randomBytes(32).toString('base64');

describe('VendorSecret', () => {
  const secret = new VendorSecret(secretText, 'test');

  it('accepts exactly the configured secret', () => {
    expect(secret.matches(secretText)).toBe(true);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong', randomBytes(32).toString('base64')],
    ['a prefix of the right one', secretText.slice(0, -1)],
    ['the right one with extra', `${secretText}x`],
    ['repeated headers', [secretText, secretText]],
  ])('refuses a secret that is %s', (_name, presented) => {
    expect(secret.matches(presented)).toBe(false);
  });

  it('refuses to start without a secret or with one that is not 32 bytes', () => {
    expect(() => new VendorSecret(undefined, 'test')).toThrow(/VERIFICATION_VENDOR_SECRET/);
    expect(() => new VendorSecret('c2hvcnQ=', 'test')).toThrow(/32 random bytes/);
  });

  it('allows the local development secret outside production only', () => {
    expect(() => new VendorSecret(LOCAL_DEV_VENDOR_SECRET, 'development')).not.toThrow();
    expect(() => new VendorSecret(LOCAL_DEV_VENDOR_SECRET, 'production')).toThrow(/production/);
  });
});
