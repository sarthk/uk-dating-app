export const DEFAULT_LIKES_DAILY_CAP = 15;

// Likes a member can send per UK day (spec section 3, feature 5). Anything but a whole number of
// at least 1 stops the API starting rather than quietly allowing none or unlimited.
export function readLikesDailyCap(env: NodeJS.ProcessEnv): number {
  const raw = env.LIKES_DAILY_CAP;
  if (raw === undefined || raw === '') return DEFAULT_LIKES_DAILY_CAP;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('LIKES_DAILY_CAP must be a whole number of at least 1.');
  }
  return value;
}
