import { z } from 'zod';
import { checkAge } from './age.js';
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

// Body of POST /auth/verify: the same number as before and the 6-digit code from the text.
// Anything else is rejected before it reaches the database.
export const verifyOtpBodySchema = z.strictObject({
  phone: requestOtpBodySchema.shape.phone,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your text message.'),
});

export type VerifyOtpBody = z.output<typeof verifyOtpBodySchema>;

// A member gets a normal session. Someone new gets a short sign-up session that only proves they
// hold the number: no account exists until their date of birth has been checked.
export interface VerifyOtpResponse {
  outcome: 'member' | 'signup';
  token: string;
  expiresInSeconds: number;
}

// Body of POST /auth/signup: the date of birth, as YYYY-MM-DD. Dates that do not exist or are in
// the future are rejected here; whether the person is 18 or over is decided by the age check on
// the server. The message never repeats the date, so it cannot end up in a log.
export const signupBodySchema = z.strictObject({
  dateOfBirth: z.string().refine((value) => checkAge(value).status !== 'invalid', {
    message: 'Enter a real date of birth in the format YYYY-MM-DD.',
  }),
});

export type SignupBody = z.output<typeof signupBodySchema>;

// A new member gets a normal member token, exactly as if they had signed in.
export interface SignupResponse {
  token: string;
  expiresInSeconds: number;
}
