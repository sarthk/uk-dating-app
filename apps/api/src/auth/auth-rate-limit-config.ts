export const DEFAULT_AUTH_IP_LIMIT = 60;
export const DEFAULT_AUTH_IP_WINDOW_SECONDS = 600;

export interface AuthRateLimitConfig {
  limit: number;
  windowSeconds: number;
}

function positiveWholeNumber(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a whole number of at least 1.`);
  }
  return value;
}

// Requests allowed per client address across the sign-in routes in each window. The default is
// generous because many phones on a mobile network can share one address.
export function readAuthRateLimitConfig(env: NodeJS.ProcessEnv): AuthRateLimitConfig {
  return {
    limit: positiveWholeNumber('AUTH_IP_LIMIT', env.AUTH_IP_LIMIT, DEFAULT_AUTH_IP_LIMIT),
    windowSeconds: positiveWholeNumber(
      'AUTH_IP_WINDOW_SECONDS',
      env.AUTH_IP_WINDOW_SECONDS,
      DEFAULT_AUTH_IP_WINDOW_SECONDS,
    ),
  };
}
