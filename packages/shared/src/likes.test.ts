import { describe, expect, it } from 'vitest';
import { LIKE_COMMENT_MAX_LENGTH, likeBodySchema } from './likes.js';

const memberId = '3f2b8f0e-6a52-4c1e-9d1c-7a3f1f0f2b11';

describe('likeBodySchema', () => {
  it('accepts a member with or without a comment', () => {
    expect(likeBodySchema.safeParse({ memberId }).success).toBe(true);
    expect(likeBodySchema.parse({ memberId, comment: '  Love the hills photo.  ' }).comment).toBe(
      'Love the hills photo.',
    );
  });

  it('refuses a missing or malformed member id and unknown fields', () => {
    expect(likeBodySchema.safeParse({}).success).toBe(false);
    expect(likeBodySchema.safeParse({ memberId: 'abc' }).success).toBe(false);
    expect(likeBodySchema.safeParse({ memberId, extra: 1 }).success).toBe(false);
  });

  it('refuses an empty, blank, non-text or over-long comment', () => {
    for (const comment of ['', '   ', 5, 'x'.repeat(LIKE_COMMENT_MAX_LENGTH + 1)]) {
      expect(likeBodySchema.safeParse({ memberId, comment }).success).toBe(false);
    }
    expect(
      likeBodySchema.safeParse({ memberId, comment: 'x'.repeat(LIKE_COMMENT_MAX_LENGTH) }).success,
    ).toBe(true);
  });
});
