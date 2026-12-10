import { describe, expect, it } from 'vitest';
import { requestOtpBodySchema, signupBodySchema, verifyOtpBodySchema } from './auth.js';

describe('requestOtpBodySchema', () => {
  it('normalises a UK mobile number to E.164', () => {
    expect(requestOtpBodySchema.parse({ phone: '07700 900123' })).toEqual({
      phone: '+447700900123',
    });
  });

  it('rejects numbers that are not UK mobiles, with a message that does not repeat the input', () => {
    const result = requestOtpBodySchema.safeParse({ phone: '0113 496 0123' });
    expect(result.success).toBe(false);
    const message = result.error?.issues[0]?.message ?? '';
    expect(message).toBe('Enter a UK mobile number, for example 07700 900123.');
    expect(message).not.toContain('496');
  });

  it('rejects a missing phone, a non-string phone and unexpected fields', () => {
    expect(requestOtpBodySchema.safeParse({}).success).toBe(false);
    expect(requestOtpBodySchema.safeParse({ phone: 7700900123 }).success).toBe(false);
    expect(requestOtpBodySchema.safeParse({ phone: '07700 900123', admin: true }).success).toBe(
      false,
    );
    expect(requestOtpBodySchema.safeParse(null).success).toBe(false);
    expect(requestOtpBodySchema.safeParse('07700 900123').success).toBe(false);
  });
});

describe('verifyOtpBodySchema', () => {
  it('normalises the number and keeps a 6-digit code', () => {
    expect(verifyOtpBodySchema.parse({ phone: '07700 900123', code: '012345' })).toEqual({
      phone: '+447700900123',
      code: '012345',
    });
  });

  it.each(['12345', '1234567', 'abcdef', '12 345', '', ' 123456'])(
    'rejects the code %j',
    (code) => {
      const result = verifyOtpBodySchema.safeParse({ phone: '07700 900123', code });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(
        'Enter the 6-digit code from your text message.',
      );
    },
  );

  it('rejects a missing field, a numeric code and unexpected fields', () => {
    expect(verifyOtpBodySchema.safeParse({ phone: '07700 900123' }).success).toBe(false);
    expect(verifyOtpBodySchema.safeParse({ code: '123456' }).success).toBe(false);
    expect(verifyOtpBodySchema.safeParse({ phone: '07700 900123', code: 123456 }).success).toBe(
      false,
    );
    expect(
      verifyOtpBodySchema.safeParse({ phone: '07700 900123', code: '123456', userId: 'x' }).success,
    ).toBe(false);
  });
});

describe('signupBodySchema', () => {
  it('accepts a real past date and nothing else in the body', () => {
    expect(signupBodySchema.safeParse({ dateOfBirth: '1990-04-12' }).success).toBe(true);
    expect(signupBodySchema.safeParse({ dateOfBirth: '1990-04-12', extra: 1 }).success).toBe(false);
  });

  it('rejects dates that do not exist, future dates and other formats', () => {
    for (const dateOfBirth of ['2000-02-30', '2999-01-01', '12/04/1990', '', '1899-01-01']) {
      expect(signupBodySchema.safeParse({ dateOfBirth }).success).toBe(false);
    }
    expect(signupBodySchema.safeParse({ dateOfBirth: 19900412 }).success).toBe(false);
    expect(signupBodySchema.safeParse({}).success).toBe(false);
  });

  it('leaves the under-18 decision to the age check, so a child gets a clear refusal', () => {
    const young = new Date();
    young.setUTCFullYear(young.getUTCFullYear() - 10);
    expect(
      signupBodySchema.safeParse({ dateOfBirth: young.toISOString().slice(0, 10) }).success,
    ).toBe(true);
  });

  it('never repeats the date in its error message', () => {
    const result = signupBodySchema.safeParse({ dateOfBirth: '2000-02-30' });
    expect(JSON.stringify(result)).not.toContain('2000-02-30');
  });
});
