import { describe, expect, it } from 'vitest';
import { CONSENT_KINDS, CONSENT_WORDING_VERSION, consentBodySchema } from './consent.js';

const valid = {
  wordingVersion: CONSENT_WORDING_VERSION,
  gender: false,
  orientation: true,
  face_check: true,
};

describe('consentBodySchema', () => {
  it('accepts an answer for every kind', () => {
    expect(consentBodySchema.safeParse(valid).success).toBe(true);
  });

  it('has a field for every consent kind', () => {
    for (const kind of CONSENT_KINDS) expect(kind in valid).toBe(true);
  });

  it('rejects a missing choice, so nothing is assumed', () => {
    expect(consentBodySchema.safeParse({ ...valid, face_check: undefined }).success).toBe(false);
  });

  it('rejects non-boolean choices and unknown fields', () => {
    expect(consentBodySchema.safeParse({ ...valid, gender: 'yes' }).success).toBe(false);
    expect(consentBodySchema.safeParse({ ...valid, userId: 'x' }).success).toBe(false);
  });
});
