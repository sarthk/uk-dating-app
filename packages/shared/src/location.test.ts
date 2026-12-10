import { describe, expect, it } from 'vitest';
import { roundCoordinate } from './location.js';

describe('roundCoordinate', () => {
  it('rounds to two decimal places, about 1 km', () => {
    expect(roundCoordinate(53.80084)).toBe(53.8);
    expect(roundCoordinate(-1.54916)).toBe(-1.55);
  });

  it('is idempotent', () => {
    expect(roundCoordinate(roundCoordinate(53.7967))).toBe(53.8);
  });
});
