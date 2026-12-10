import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { bearerToken } from './bearer-token.js';
import { SessionTokens } from './session-tokens.js';

export interface SignupRequest {
  headers: Record<string, string | string[] | undefined>;
  signup?: { phoneHash: string };
}

// Lets a request through only with a current sign-up token, which proves the caller has just
// confirmed a phone number that has no account yet. A member token is refused: that person
// already has an account. Missing, malformed, badly signed and expired tokens all get the same 401.
@Injectable()
export class SignupAuthGuard implements CanActivate {
  constructor(@Inject(SessionTokens) private readonly tokens: SessionTokens) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SignupRequest>();
    const token = bearerToken(request.headers.authorization);
    const claims = token === null ? null : await this.tokens.verify(token);
    if (claims === null) {
      throw new UnauthorizedException('Please confirm your phone number again.');
    }
    if (claims.scope !== 'signup') {
      throw new ForbiddenException('You already have an account. Please sign in.');
    }
    request.signup = { phoneHash: claims.phoneHash };
    return true;
  }
}

// The phone hash from the sign-up token the guard has already checked. Only use it on routes
// behind SignupAuthGuard; it never reads anything from the body, query or path.
export const CurrentSignup = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const signup = context.switchToHttp().getRequest<SignupRequest>().signup;
  if (!signup) {
    throw new Error('CurrentSignup used on a route without SignupAuthGuard.');
  }
  return signup;
});
