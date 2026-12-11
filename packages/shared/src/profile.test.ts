import { describe, expect, it } from 'vitest';
import {
  BIO_MAX_LENGTH,
  canViewerSee,
  DEFAULT_FIELD_VISIBILITY,
  DISPLAY_NAME_MAX_LENGTH,
  INTEREST_MAX_LENGTH,
  MAX_INTERESTS,
  PROMPT_ANSWER_MAX_LENGTH,
  PROMPT_QUESTIONS,
  RELATIONSHIP_GOALS,
  SELF_DESCRIPTION_MAX_LENGTH,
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

describe('prompts, interests and availability', () => {
  const question = PROMPT_QUESTIONS[0];

  it('accepts up to three prompts from the list and trims the answers', () => {
    expect(parse({ prompts: [{ question, answer: '  a walk  ' }] })).toMatchObject({
      success: true,
      data: { prompts: [{ question, answer: 'a walk' }] },
    });
    const three = PROMPT_QUESTIONS.slice(0, 3).map((q) => ({ question: q, answer: 'x' }));
    expect(parse({ prompts: three }).success).toBe(true);
    expect(
      parse({ prompts: PROMPT_QUESTIONS.slice(0, 4).map((q) => ({ question: q, answer: 'x' })) })
        .success,
    ).toBe(false);
    expect(parse({ prompts: [] }).success).toBe(true);
  });

  it('rejects free-text questions, blank or long answers and repeated prompts', () => {
    expect(parse({ prompts: [{ question: 'Call me on', answer: 'x' }] }).success).toBe(false);
    expect(parse({ prompts: [{ question, answer: '   ' }] }).success).toBe(false);
    expect(
      parse({ prompts: [{ question, answer: 'a'.repeat(PROMPT_ANSWER_MAX_LENGTH + 1) }] }).success,
    ).toBe(false);
    expect(
      parse({
        prompts: [
          { question, answer: 'a' },
          { question, answer: 'b' },
        ],
      }).success,
    ).toBe(false);
    expect(parse({ prompts: [{ question, answer: 'a', extra: 1 }] }).success).toBe(false);
  });

  it('limits interests, trims them and rejects blanks and repeats in any case', () => {
    expect(parse({ interests: [' hiking ', 'Board games'] })).toMatchObject({
      success: true,
      data: { interests: ['hiking', 'Board games'] },
    });
    expect(
      parse({ interests: Array.from({ length: MAX_INTERESTS }, (_, i) => `i${i}`) }).success,
    ).toBe(true);
    expect(
      parse({ interests: Array.from({ length: MAX_INTERESTS + 1 }, (_, i) => `i${i}`) }).success,
    ).toBe(false);
    expect(parse({ interests: [' '] }).success).toBe(false);
    expect(parse({ interests: ['a'.repeat(INTEREST_MAX_LENGTH + 1)] }).success).toBe(false);
    expect(parse({ interests: ['Hiking', 'hiking'] }).success).toBe(false);
  });

  it('accepts weekly availability slots and rejects unknown or repeated ones', () => {
    expect(
      parse({
        availability: [
          { day: 'sat', part: 'morning' },
          { day: 'sat', part: 'evening' },
        ],
      }).success,
    ).toBe(true);
    expect(parse({ availability: [] }).success).toBe(true);
    expect(parse({ availability: [{ day: 'someday', part: 'morning' }] }).success).toBe(false);
    expect(parse({ availability: [{ day: 'mon', part: 'night' }] }).success).toBe(false);
    expect(
      parse({
        availability: [
          { day: 'mon', part: 'evening' },
          { day: 'mon', part: 'evening' },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('field visibility', () => {
  it('starts with gender and orientation shown to nobody', () => {
    expect(DEFAULT_FIELD_VISIBILITY).toEqual({ gender: 'only_me', orientation: 'only_me' });
  });

  it('accepts one or both fields with a known level, and nothing else', () => {
    expect(parse({ visibility: { gender: 'everyone' } }).success).toBe(true);
    expect(parse({ visibility: { gender: 'matches', orientation: 'only_me' } }).success).toBe(true);
    expect(parse({ visibility: {} }).success).toBe(false);
    expect(parse({ visibility: { gender: 'public' } }).success).toBe(false);
    expect(parse({ visibility: { age: 'everyone' } }).success).toBe(false);
  });

  it('decides who sees a field', () => {
    expect(canViewerSee('only_me', 'owner')).toBe(true);
    expect(canViewerSee('only_me', 'match')).toBe(false);
    expect(canViewerSee('only_me', 'other')).toBe(false);
    expect(canViewerSee('matches', 'match')).toBe(true);
    expect(canViewerSee('matches', 'other')).toBe(false);
    expect(canViewerSee('everyone', 'other')).toBe(true);
  });
});

describe('self-described gender and orientation', () => {
  it('trims the words, and turns an empty string or null into a clear', () => {
    expect(parse({ gender: ' woman ' })).toMatchObject({
      success: true,
      data: { gender: 'woman' },
    });
    expect(parse({ orientation: '  ' })).toMatchObject({
      success: true,
      data: { orientation: null },
    });
    expect(parse({ gender: null })).toMatchObject({ success: true, data: { gender: null } });
  });

  it('limits the length and rejects other types', () => {
    expect(parse({ gender: 'x'.repeat(SELF_DESCRIPTION_MAX_LENGTH) }).success).toBe(true);
    expect(parse({ gender: 'x'.repeat(SELF_DESCRIPTION_MAX_LENGTH + 1) }).success).toBe(false);
    expect(parse({ orientation: 5 }).success).toBe(false);
  });
});
