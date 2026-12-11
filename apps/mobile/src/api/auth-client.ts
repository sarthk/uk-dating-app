import {
  requestOtpBodySchema,
  signupBodySchema,
  verifyOtpBodySchema,
  type RequestOtpResponse,
  type SignupResponse,
  type VerifyOtpResponse,
} from '@uk-dating-app/shared';

const DEFAULT_API_URL = 'http://localhost:3000';

export type AuthApiErrorKind =
  | 'invalid_phone'
  | 'invalid_code'
  | 'invalid_date_of_birth'
  | 'wrong_code'
  | 'rate_limited'
  | 'refused'
  | 'session_expired'
  | 'unavailable';

// The message is written for members (UK English) and never repeats the number or code they
// typed, so it is safe to show on screen and cannot leak into a log.
export class AuthApiError extends Error {
  constructor(
    readonly kind: AuthApiErrorKind,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'AuthApiError';
  }
}

export interface AuthClient {
  requestCode(phone: string): Promise<RequestOtpResponse>;
  verifyCode(phone: string, code: string): Promise<VerifyOtpResponse>;
  signUp(signupToken: string, dateOfBirth: string): Promise<SignupResponse>;
}

interface AuthClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function getApiBaseUrl(): string {
  return process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL;
}

function firstIssueMessage(error: { issues: readonly { message: string }[] }): string {
  return error.issues[0]?.message ?? 'Please check what you entered and try again.';
}

export function createAuthClient(options: AuthClientOptions = {}): AuthClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function post(path: string, body: unknown, token?: string): Promise<Response> {
    try {
      return await fetchImpl(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new AuthApiError(
        'unavailable',
        'We could not reach the service. Check your connection and try again.',
      );
    }
  }

  function failure(response: Response, wrongCodeMessage: string): AuthApiError {
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      return new AuthApiError(
        'rate_limited',
        'You have tried too many times. Please wait a few minutes and try again.',
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      );
    }
    if (response.status === 401) {
      return new AuthApiError('wrong_code', wrongCodeMessage);
    }
    return new AuthApiError('unavailable', 'Something went wrong. Please try again shortly.');
  }

  return {
    async requestCode(phone) {
      const parsed = requestOtpBodySchema.safeParse({ phone });
      if (!parsed.success) {
        throw new AuthApiError('invalid_phone', firstIssueMessage(parsed.error));
      }
      const response = await post('/auth/otp', parsed.data);
      if (response.status !== 202) {
        throw failure(response, 'Something went wrong. Please try again shortly.');
      }
      return (await response.json()) as RequestOtpResponse;
    },

    async verifyCode(phone, code) {
      const parsed = verifyOtpBodySchema.safeParse({ phone, code });
      if (!parsed.success) {
        const phoneProblem = parsed.error.issues.some((issue) => issue.path[0] === 'phone');
        throw new AuthApiError(
          phoneProblem ? 'invalid_phone' : 'invalid_code',
          firstIssueMessage(parsed.error),
        );
      }
      const response = await post('/auth/verify', parsed.data);
      if (response.status !== 200) {
        throw failure(response, 'That code is not right or has expired. Please try again.');
      }
      return (await response.json()) as VerifyOtpResponse;
    },
    // The API refuses with a fixed, member-safe sentence (under 18, locked out, age not
    // confirmed, already a member), so that sentence is shown as it is. Nothing typed is echoed.
    async signUp(signupToken, dateOfBirth) {
      const parsed = signupBodySchema.safeParse({ dateOfBirth });
      if (!parsed.success) {
        throw new AuthApiError('invalid_date_of_birth', firstIssueMessage(parsed.error));
      }
      const response = await post('/auth/signup', parsed.data, signupToken);
      if (response.status === 201) {
        return (await response.json()) as SignupResponse;
      }
      if (response.status === 401) {
        throw new AuthApiError(
          'session_expired',
          'Your sign-up has timed out. Please confirm your number again.',
        );
      }
      if (response.status === 403 || response.status === 409) {
        const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
        throw new AuthApiError(
          'refused',
          typeof body?.message === 'string' ? body.message : 'We cannot create an account for you.',
        );
      }
      throw failure(response, 'Something went wrong. Please try again shortly.');
    },
  };
}
