const SEPARATORS = /[\s\-.()]/g;
const MAX_INPUT_LENGTH = 30;

// UK mobiles are 07 followed by 9 digits. 070 (personal numbers) and 076 (pagers) are not mobiles.
const UK_MOBILE_NATIONAL_NUMBER = /^7[1-57-9]\d{8}$/;

// Turns the ways people write a UK mobile number into E.164 (+447700900123), or null if the
// input is not a UK mobile number. The app is UK-only and codes are sent by SMS, so landlines
// and foreign numbers are rejected.
export function normaliseUkMobileNumber(input: string): string | null {
  if (input.length === 0 || input.length > MAX_INPUT_LENGTH) {
    return null;
  }

  const compact = input.replace(SEPARATORS, '');
  if (!/^\+?\d+$/.test(compact)) {
    return null;
  }

  let national: string;
  let international = true;
  if (compact.startsWith('+44')) {
    national = compact.slice(3);
  } else if (compact.startsWith('0044')) {
    national = compact.slice(4);
  } else if (compact.startsWith('44')) {
    national = compact.slice(2);
  } else if (compact.startsWith('0')) {
    national = compact.slice(1);
    international = false;
  } else {
    return null;
  }

  // "+44 (0)7700 900123" and "+44 07700 900123" carry the national 0 as well.
  if (international && national.startsWith('0')) {
    national = national.slice(1);
  }

  return UK_MOBILE_NATIONAL_NUMBER.test(national) ? `+44${national}` : null;
}
