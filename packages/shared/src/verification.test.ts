import { describe, expect, it } from 'vitest';
import { verificationResultBodySchema } from './verification.js';

const reference = '3f2b8c1e-5d4a-4b7e-9a60-1c2d3e4f5a6b';

describe('verificationResultBodySchema', () => {
  it('accepts a pass or a fail for a check reference', () => {
    expect(verificationResultBodySchema.safeParse({ reference, outcome: 'passed' }).success).toBe(
      true,
    );
    expect(
      verificationResultBodySchema.safeParse({ reference, outcome: 'under_age' }).success,
    ).toBe(true);
    expect(verificationResultBodySchema.safeParse({ reference, outcome: 'failed' }).success).toBe(
      true,
    );
  });

  it.each([
    ['unknown outcome', { reference, outcome: 'maybe' }],
    ['missing outcome', { reference }],
    ['reference that is not an id', { reference: 'mock-1', outcome: 'passed' }],
    ['extra fields such as a score', { reference, outcome: 'passed', score: 0.97 }],
    ['not an object', 'passed'],
  ])('rejects %s', (_name, body) => {
    expect(verificationResultBodySchema.safeParse(body).success).toBe(false);
  });
});
