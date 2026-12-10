import { describe, expect, it } from 'vitest';
import { requestOtpBodySchema, verifyOtpBodySchema } from './auth.js';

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
