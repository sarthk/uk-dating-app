export const DEFAULT_UNDER_18_LOCKOUT_DAYS = 30;

// How long a number stays locked out of sign-up after an under-18 declaration. A long default
// because the point is that trying again with another date must not work; owners can change it.
export function readUnder18LockoutDays(env: NodeJS.ProcessEnv): number {
  const raw = env.UNDER_18_LOCKOUT_DAYS;
  if (raw === undefined || raw === '') return DEFAULT_UNDER_18_LOCKOUT_DAYS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('UNDER_18_LOCKOUT_DAYS must be a whole number of at least 1.');
  }
  return value;
}
