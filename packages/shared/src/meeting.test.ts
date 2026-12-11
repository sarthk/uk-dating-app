import { describe, expect, it } from 'vitest';
import { meetingPreferenceBodySchema } from './meeting.js';

describe('meetingPreferenceBodySchema', () => {
  it('accepts a category and one or more groups', () => {
    const body = { category: 'woman', wantToMeet: ['man', 'non-binary'] };
    expect(meetingPreferenceBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ['no groups', { category: 'man', wantToMeet: [] }],
    ['a repeated group', { category: 'man', wantToMeet: ['woman', 'woman'] }],
    ['an unknown group', { category: 'man', wantToMeet: ['everyone'] }],
    ['an unknown category', { category: 'other', wantToMeet: ['man'] }],
    ['a missing category', { wantToMeet: ['man'] }],
    ['extra fields', { category: 'man', wantToMeet: ['man'], orientation: 'gay' }],
  ])('refuses %s', (_name, body) => {
    expect(meetingPreferenceBodySchema.safeParse(body).success).toBe(false);
  });
});
