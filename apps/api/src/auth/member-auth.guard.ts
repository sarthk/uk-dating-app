import { isAdult } from '@uk-dating-app/shared';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { bearerToken } from './bearer-token.js';
import type { MemberRequest } from './current-user.js';
import { MemberLookup } from './member-lookup.js';
import { SessionTokens } from './session-tokens.js';

// Lets a request through only with a current member token for a member who still exists and is
// not suspended. Sign-up tokens are refused: they only prove someone holds a phone number.
// Missing, malformed, badly signed and expired tokens all get the same 401.
@Injectable()
export class MemberAuthGuard implements CanActivate {
  constructor(
    @Inject(SessionTokens) private readonly tokens: SessionTokens,
    @Inject(MemberLookup) private readonly members: MemberLookup,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<MemberRequest>();
    const token = bearerToken(request.headers.authorization);
    const claims = token === null ? null : await this.tokens.verify(token);
    if (claims === null) {
      throw new UnauthorizedException('Please sign in again.');
    }
    if (claims.scope !== 'member') {
      throw new ForbiddenException('Finish signing up to use this.');
    }

    // Checked on every request so a suspension takes effect at once, not when the token expires.
    const access = await this.members.findAccessById(claims.userId);
    if (access === null) {
      throw new UnauthorizedException('Please sign in again.');
    }
    // Adult gate (Online Safety Act): the stored date of birth is re-checked on every request, so
    // no under-18 account can reach member routes, whatever token it holds or how it was created.
    if (!isAdult(access.dateOfBirth)) {
      throw new ForbiddenException('You must be 18 or over to use this app.');
    }
    if (access.status === 'suspended') {
      throw new ForbiddenException('This account is suspended.');
    }

    request.member = { userId: claims.userId };
    return true;
  }
}
