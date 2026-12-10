import { z } from 'zod';
import { normaliseUkMobileNumber } from './phone.js';

// Body of POST /auth/otp. `phone` is normalised to E.164 on the way in, so the API only ever
// sees +44... numbers. The message is shown to members, so it is in UK English and never
// repeats what they typed.
export const requestOtpBodySchema = z.strictObject({
  phone: z.string().transform((value, context) => {
    const normalised = normaliseUkMobileNumber(value);
    if (normalised === null) {
      context.addIssue({
        code: 'custom',
        message: 'Enter a UK mobile number, for example 07700 900123.',
      });
      return z.NEVER;
    }
    return normalised;
  }),
});

export type RequestOtpBody = z.output<typeof requestOtpBodySchema>;

export interface RequestOtpResponse {
  expiresInSeconds: number;
}
