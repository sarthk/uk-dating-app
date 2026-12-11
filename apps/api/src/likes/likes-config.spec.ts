import { DEFAULT_LIKES_DAILY_CAP, readLikesDailyCap } from './likes-config.js';

describe('readLikesDailyCap', () => {
  it('defaults to 15 when unset or empty', () => {
    expect(DEFAULT_LIKES_DAILY_CAP).toBe(15);
    expect(readLikesDailyCap({})).toBe(15);
    expect(readLikesDailyCap({ LIKES_DAILY_CAP: '' })).toBe(15);
  });

  it('reads a whole number from the environment', () => {
    expect(readLikesDailyCap({ LIKES_DAILY_CAP: '3' })).toBe(3);
  });

  it('refuses zero, negatives, fractions and text', () => {
    for (const value of ['0', '-1', '2.5', 'many']) {
      expect(() => readLikesDailyCap({ LIKES_DAILY_CAP: value })).toThrow(/LIKES_DAILY_CAP/);
    }
  });
});
