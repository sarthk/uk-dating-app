import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export interface CurrentMember {
  userId: string;
}

// What the guard attaches to a request once it has accepted a member token.
export interface MemberRequest {
  headers: Record<string, string | string[] | undefined>;
  member?: CurrentMember;
}

// The signed-in member's id, taken from the request the guard has already checked. Only use it on
// routes behind MemberAuthGuard; it never reads the id from the body, query or path.
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const member = context.switchToHttp().getRequest<MemberRequest>().member;
  if (!member) {
    throw new Error('CurrentUser used on a route without MemberAuthGuard.');
  }
  return member;
});
