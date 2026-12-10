import { describe, expect, it } from 'vitest';
import { normaliseUkMobileNumber } from './phone.js';

describe('normaliseUkMobileNumber', () => {
  it.each([
    ['07700 900123'],
    ['07700900123'],
    ['07700-900-123'],
    ['(07700) 900123'],
    ['+447700900123'],
    ['+44 7700 900123'],
    ['+44 (0)7700 900123'],
    ['+44 07700 900123'],
    ['447700900123'],
    ['00 44 7700 900123'],
    ['0044 (0)7700 900123'],
    ['  07700 900123  '],
  ])('accepts %s as +447700900123', (input) => {
    expect(normaliseUkMobileNumber(input.trim())).toBe('+447700900123');
  });

  it('accepts the mobile ranges 071 to 075 and 077 to 079', () => {
    for (const prefix of ['071', '072', '073', '074', '075', '077', '078', '079']) {
      expect(normaliseUkMobileNumber(`0${prefix.slice(1)}12345678`)).toBe(
        `+44${prefix.slice(1)}12345678`,
      );
    }
  });

  it.each([
    ['empty', ''],
    ['too short', '07700 90012'],
    ['too long', '07700 9001234'],
    ['a Leeds landline', '0113 496 0123'],
    ['a personal number (070)', '07012 345678'],
    ['a pager (076)', '07612 345678'],
    ['a US number', '+1 415 555 0132'],
    ['an Irish mobile', '+353 85 123 4567'],
    ['letters', '07700 90012x'],
    ['a plus in the middle', '07700+900123'],
    ['two plus signs', '++447700900123'],
    ['no leading zero or country code', '7700900123'],
    ['44 followed by a landline', '441134960123'],
    ['a doubled national zero', '007700 900123'],
    ['two national zeros after +44', '+44 007700 900123'],
    ['a very long string', '0'.repeat(200)],
  ])('rejects %s', (_label, input) => {
    expect(normaliseUkMobileNumber(input)).toBeNull();
  });

  it('gives the same result for the same number written differently', () => {
    const forms = ['07911 123456', '+44 7911 123456', '0044 7911 123456'];
    expect(new Set(forms.map(normaliseUkMobileNumber)).size).toBe(1);
  });
});
