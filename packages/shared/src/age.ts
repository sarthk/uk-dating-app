export const MINIMUM_AGE = 18;

export type AgeCheck =
  { status: 'adult'; age: number } | { status: 'under_age' } | { status: 'invalid' };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EARLIEST_YEAR = 1900;

/** Calendar date in the UK, so "today" does not shift with the server's time zone. */
function ukToday(now: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const pick = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return { year: pick('year'), month: pick('month'), day: pick('day') };
}

function parseDateOfBirth(value: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < EARLIEST_YEAR) return null;
  const real = new Date(Date.UTC(year, month - 1, day));
  const isRealDate =
    real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
  return isRealDate ? { year, month, day } : null;
}

/**
 * Age check for the 18+ rule (Online Safety Act age assurance, spec §6).
 * Takes an ISO date of birth (YYYY-MM-DD). A 29 February birthday counts from 1 March
 * in other years. Dates in the future or that do not exist are `invalid`.
 */
export function checkAge(dateOfBirth: string, now: Date = new Date()): AgeCheck {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return { status: 'invalid' };

  const today = ukToday(now);
  let age = today.year - dob.year;
  const birthdayPassed =
    today.month > dob.month || (today.month === dob.month && today.day >= dob.day);
  if (!birthdayPassed) age -= 1;

  if (age < 0) return { status: 'invalid' };
  return age >= MINIMUM_AGE ? { status: 'adult', age } : { status: 'under_age' };
}

export function isAdult(dateOfBirth: string, now: Date = new Date()): boolean {
  return checkAge(dateOfBirth, now).status === 'adult';
}
