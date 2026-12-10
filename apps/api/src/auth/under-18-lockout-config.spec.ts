import {
  DEFAULT_UNDER_18_LOCKOUT_DAYS,
  readUnder18LockoutDays,
} from './under-18-lockout-config.js';

describe('readUnder18LockoutDays', () => {
  it('defaults to 30 days', () => {
    expect(readUnder18LockoutDays({})).toBe(DEFAULT_UNDER_18_LOCKOUT_DAYS);
    expect(DEFAULT_UNDER_18_LOCKOUT_DAYS).toBe(30);
    expect(readUnder18LockoutDays({ UNDER_18_LOCKOUT_DAYS: '' })).toBe(30);
  });

  it('reads a whole number of days', () => {
    expect(readUnder18LockoutDays({ UNDER_18_LOCKOUT_DAYS: '7' })).toBe(7);
  });

  it.each(['0', '-1', '1.5', 'soon'])('refuses %s so the API does not start', (value) => {
    expect(() => readUnder18LockoutDays({ UNDER_18_LOCKOUT_DAYS: value })).toThrow(
      'UNDER_18_LOCKOUT_DAYS',
    );
  });
});
