import { describe, expect, it } from 'vitest';
import {
  BIO_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  RELATIONSHIP_GOALS,
  updateProfileBodySchema,
} from './profile.js';

const parse = (input: unknown) => updateProfileBodySchema.safeParse(input);

describe('updateProfileBodySchema', () => {
  it('accepts each relationship goal', () => {
    for (const goal of RELATIONSHIP_GOALS) {
      expect(parse({ goal }).success).toBe(true);
    }
  });

  it('rejects an unknown goal and a removed goal', () => {
    expect(parse({ goal: 'casual' }).success).toBe(false);
    expect(parse({ goal: null }).success).toBe(false);
    expect(parse({ goal: '' }).success).toBe(false);
  });

  it('trims the display name and rejects blank or over-long names', () => {
    expect(parse({ displayName: '  Amira  ' })).toMatchObject({
      success: true,
      data: { displayName: 'Amira' },
    });
    expect(parse({ displayName: '   ' }).success).toBe(false);
    expect(parse({ displayName: 'a'.repeat(DISPLAY_NAME_MAX_LENGTH) }).success).toBe(true);
    expect(parse({ displayName: 'a'.repeat(DISPLAY_NAME_MAX_LENGTH + 1) }).success).toBe(false);
    expect(parse({ displayName: null }).success).toBe(false);
  });

  it('turns an empty bio into null so it clears the bio', () => {
    expect(parse({ bio: '   ' })).toMatchObject({ success: true, data: { bio: null } });
    expect(parse({ bio: null })).toMatchObject({ success: true, data: { bio: null } });
    expect(parse({ bio: 'a'.repeat(BIO_MAX_LENGTH) }).success).toBe(true);
    expect(parse({ bio: 'a'.repeat(BIO_MAX_LENGTH + 1) }).success).toBe(false);
  });

  it('needs at least one field', () => {
    expect(parse({}).success).toBe(false);
  });

  it('rejects fields it does not own, such as status or user id', () => {
    expect(parse({ goal: 'long-term', status: 'verified' }).success).toBe(false);
    expect(parse({ displayName: 'Sam', userId: 'x' }).success).toBe(false);
  });

  it('keeps messages free of what was typed', () => {
    const result = parse({ displayName: 'x'.repeat(80) });
    expect(JSON.stringify(result)).not.toContain('x'.repeat(80));
  });
});
