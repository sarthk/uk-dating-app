import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { type LikeBody, type LikeResponse, likeBodySchema } from '@uk-dating-app/shared';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { LikesService } from './likes.service.js';

// The liker is the signed-in member; the id comes from the token, never the request.
@Controller('likes')
@UseGuards(MemberAuthGuard)
export class LikesController {
  constructor(@Inject(LikesService) private readonly likes: LikesService) {}

  @Post()
  @HttpCode(200)
  like(
    @CurrentUser() member: CurrentMember,
    @Body(new ZodValidationPipe(likeBodySchema)) body: LikeBody,
  ): Promise<LikeResponse> {
    return this.likes.like(member.userId, body);
  }
}
