import { describe, expect, it } from 'vitest';
import { requestOtpBodySchema } from './auth.js';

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
