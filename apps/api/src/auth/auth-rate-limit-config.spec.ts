import {
  DEFAULT_AUTH_IP_LIMIT,
  DEFAULT_AUTH_IP_WINDOW_SECONDS,
  readAuthRateLimitConfig,
} from './auth-rate-limit-config.js';

describe('readAuthRateLimitConfig', () => {
  it('uses the defaults when nothing is set', () => {
    expect(readAuthRateLimitConfig({})).toEqual({
      limit: DEFAULT_AUTH_IP_LIMIT,
      windowSeconds: DEFAULT_AUTH_IP_WINDOW_SECONDS,
    });
    expect(readAuthRateLimitConfig({ AUTH_IP_LIMIT: '' })).toMatchObject({
      limit: DEFAULT_AUTH_IP_LIMIT,
    });
  });

  it('reads both values from the environment', () => {
    expect(readAuthRateLimitConfig({ AUTH_IP_LIMIT: '5', AUTH_IP_WINDOW_SECONDS: '30' })).toEqual({
      limit: 5,
      windowSeconds: 30,
    });
  });

  it.each(['0', '-1', '1.5', 'many', ' '])(
    'refuses %j rather than switching the limit off',
    (raw) => {
      expect(() => readAuthRateLimitConfig({ AUTH_IP_LIMIT: raw })).toThrow(/AUTH_IP_LIMIT/);
      expect(() => readAuthRateLimitConfig({ AUTH_IP_WINDOW_SECONDS: raw })).toThrow(
        /AUTH_IP_WINDOW_SECONDS/,
      );
    },
  );
});
