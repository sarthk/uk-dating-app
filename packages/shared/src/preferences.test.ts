import { describe, expect, it } from 'vitest';
import {
  DEALBREAKERS,
  DEFAULT_PREFERENCES,
  kmToMiles,
  MAX_DISTANCE_KM,
  MAX_DISTANCE_MILES,
  milesToKm,
  preferencesBodySchema,
} from './preferences.js';

const valid = {
  ageMin: 28,
  ageMax: 40,
  distanceKm: 15,
  goals: ['long-term', 'not-sure'],
  dealbreakers: ['no-shared-interests'],
};

describe('preferencesBodySchema', () => {
  it('accepts a full, valid set', () => {
    expect(preferencesBodySchema.parse(valid)).toEqual(valid);
  });

  it('accepts the defaults', () => {
    expect(preferencesBodySchema.safeParse(DEFAULT_PREFERENCES).success).toBe(true);
  });

  it.each([
    ['under 18', { ageMin: 17 }],
    ['over 99', { ageMax: 100 }],
    ['fractional age', { ageMin: 30.5 }],
    ['oldest below youngest', { ageMin: 40, ageMax: 30 }],
    ['zero distance', { distanceKm: 0 }],
    ['distance over the cap', { distanceKm: 101 }],
    ['unknown goal', { goals: ['marriage'] }],
    ['repeated goal', { goals: ['long-term', 'long-term'] }],
    ['three dealbreakers', { dealbreakers: [...DEALBREAKERS, 'no-shared-interests'] }],
    ['dropped dealbreaker', { dealbreakers: ['different-goal'] }],
    ['unknown dealbreaker', { dealbreakers: ['smoker'] }],
    ['repeated dealbreaker', { dealbreakers: ['no-shared-interests', 'no-shared-interests'] }],
    ['extra field', { userId: 'x' }],
    ['text for a number', { distanceKm: '15' }],
  ])('refuses %s', (_name, change) => {
    expect(preferencesBodySchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it('allows exactly two dealbreakers and no goals', () => {
    const body = {
      ...valid,
      goals: [],
      dealbreakers: ['no-shared-interests', 'no-shared-availability'],
    };
    expect(preferencesBodySchema.safeParse(body).success).toBe(true);
  });
});

describe('miles and kilometres', () => {
  it('converts at the edge and rounds to whole numbers', () => {
    expect(milesToKm(1)).toBe(2);
    expect(milesToKm(10)).toBe(16);
    expect(kmToMiles(25)).toBe(16);
    expect(kmToMiles(1)).toBe(1);
  });

  it('keeps the 100 km cap as its mile equivalent', () => {
    expect(MAX_DISTANCE_MILES).toBe(62);
    expect(milesToKm(MAX_DISTANCE_MILES)).toBeLessThanOrEqual(MAX_DISTANCE_KM);
    expect(milesToKm(MAX_DISTANCE_MILES + 1)).toBeGreaterThan(MAX_DISTANCE_KM);
  });
});
